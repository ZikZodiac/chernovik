interface HostRequest {
  operation: 'exec' | 'run' | 'get' | 'all' | 'transaction';
  sql: string;
  action?: 'begin' | 'commit' | 'rollback';
  savepoint?: string;
  parameters?: readonly unknown[];
}

interface HostResponse {
  result?: unknown;
  error?: string;
}

const BASE64_ALPHABET =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function encodeBytes(bytes: Uint8Array): string {
  let encoded = '';
  for (let index = 0; index < bytes.length; index += 3) {
    const first = bytes[index] ?? 0;
    const second = bytes[index + 1];
    const third = bytes[index + 2];
    encoded += BASE64_ALPHABET[first >> 2];
    encoded += BASE64_ALPHABET[((first & 3) << 4) | ((second ?? 0) >> 4)];
    if (second === undefined) {
      encoded += '==';
    } else {
      encoded += BASE64_ALPHABET[((second & 15) << 2) | ((third ?? 0) >> 6)];
      encoded += third === undefined ? '=' : BASE64_ALPHABET[third & 63];
    }
  }
  return encoded;
}

function decodeBytes(encoded: string): Uint8Array {
  const output = new Uint8Array(Math.floor((encoded.length * 3) / 4));
  let outputIndex = 0;
  for (let index = 0; index < encoded.length; index += 4) {
    const first = BASE64_ALPHABET.indexOf(encoded[index] ?? '');
    const second = BASE64_ALPHABET.indexOf(encoded[index + 1] ?? '');
    const thirdCharacter = encoded[index + 2] ?? '=';
    const fourthCharacter = encoded[index + 3] ?? '=';
    const third =
      thirdCharacter === '=' ? 0 : BASE64_ALPHABET.indexOf(thirdCharacter);
    const fourth =
      fourthCharacter === '=' ? 0 : BASE64_ALPHABET.indexOf(fourthCharacter);
    output[outputIndex++] = (first << 2) | (second >> 4);
    if (thirdCharacter !== '=') {
      output[outputIndex++] = ((second & 15) << 4) | (third >> 2);
    }
    if (fourthCharacter !== '=') {
      output[outputIndex++] = ((third & 3) << 6) | fourth;
    }
  }
  return output.subarray(0, outputIndex);
}

function encodeValue(value: unknown): unknown {
  if (value instanceof Uint8Array) {
    return { __chernovikBlob: encodeBytes(value) };
  }
  if (Array.isArray(value)) {
    return value.map(encodeValue);
  }
  return value;
}

function decodeValue(value: unknown): unknown {
  if (
    typeof value === 'object' &&
    value !== null &&
    '__chernovikBlob' in value &&
    typeof value.__chernovikBlob === 'string'
  ) {
    return decodeBytes(value.__chernovikBlob);
  }
  if (Array.isArray(value)) {
    return value.map(decodeValue);
  }
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, decodeValue(item)]),
    );
  }
  return value;
}

export function createBridgeDriver(invoke: (request: string) => string): {
  exec(sql: string): void;
  prepare(sql: string): {
    run(...parameters: readonly unknown[]): {
      changes: number | bigint;
      lastInsertRowid: number | bigint;
    };
    get<Row extends object = Record<string, unknown>>(
      ...parameters: readonly unknown[]
    ): Row | undefined;
    all<Row extends object = Record<string, unknown>>(
      ...parameters: readonly unknown[]
    ): Row[];
  };
  transaction<Result>(operation: () => Result): Result;
  close(): void;
} {
  let transactionDepth = 0;
  let savepointSequence = 0;

  function call<Row>(request: HostRequest): Row {
    const response = JSON.parse(
      invoke(
        JSON.stringify({
          ...request,
          parameters: request.parameters?.map(encodeValue),
        }),
      ),
    ) as HostResponse;
    if (response.error !== undefined) {
      throw new Error(response.error);
    }
    return decodeValue(response.result) as Row;
  }

  function exec(sql: string): void {
    call<undefined>({ operation: 'exec', sql });
  }

  return {
    exec,
    prepare(sql) {
      return {
        run(...parameters: readonly unknown[]) {
          return call({
            operation: 'run',
            sql,
            parameters,
          }) as {
            changes: number | bigint;
            lastInsertRowid: number | bigint;
          };
        },
        get<Row extends object = Record<string, unknown>>(
          ...parameters: readonly unknown[]
        ) {
          const row = call<Row | null>({
            operation: 'get',
            sql,
            parameters,
          });
          return row === null ? undefined : row;
        },
        all<Row extends object = Record<string, unknown>>(
          ...parameters: readonly unknown[]
        ) {
          return call<Row[]>({
            operation: 'all',
            sql,
            parameters,
          });
        },
      };
    },
    transaction<Result>(operation: () => Result): Result {
      const nested = transactionDepth > 0;
      const savepoint = nested ? `spike_${++savepointSequence}` : undefined;
      call<undefined>({
        operation: 'transaction',
        sql: '',
        action: 'begin',
        savepoint,
      });
      transactionDepth += 1;
      try {
        const result = operation();
        call<undefined>({
          operation: 'transaction',
          sql: '',
          action: 'commit',
          savepoint,
        });
        return result;
      } catch (error) {
        call<undefined>({
          operation: 'transaction',
          sql: '',
          action: 'rollback',
          savepoint,
        });
        throw error;
      } finally {
        transactionDepth -= 1;
      }
    },
    close() {
      return;
    },
  };
}
