import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { webcrypto } from 'node:crypto';
import vm from 'node:vm';
import { performance } from 'node:perf_hooks';

const spikeDirectory = fileURLToPath(new URL('../', import.meta.url));
const assetDirectory = `${spikeDirectory}build/generated/assets/spike`;
const database = new DatabaseSync(':memory:');
let vmContext;
let directDriver;
const context = vm.createContext({
  BigInt,
  Intl,
  TextDecoder,
  TextEncoder,
  Uint8Array,
  console,
  crypto: webcrypto,
  performance,
  cherSpikeNow: () => performance.now(),
  ChernovikSpikeHost: {
    call: dispatch,
    createDriver: () => directDriver,
    engineReady: () => 0,
    finish: (result) => {
      console.log(result);
    },
    memory: () => JSON.stringify(process.memoryUsage()),
  },
});
vmContext = context;

function decodeParameter(value) {
  if (
    typeof value === 'object' &&
    value !== null &&
    typeof value.__chernovikBlob === 'string'
  ) {
    return Buffer.from(value.__chernovikBlob, 'base64');
  }
  return value;
}

function encodeValue(value) {
  if (value instanceof Uint8Array) {
    return { __chernovikBlob: Buffer.from(value).toString('base64') };
  }
  if (Array.isArray(value)) {
    return value.map(encodeValue);
  }
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, encodeValue(item)]),
    );
  }
  return value;
}

function normalizeForVm(value, context) {
  if (value instanceof Uint8Array) {
    return new context.Uint8Array(value);
  }
  if (Array.isArray(value)) {
    return value.map((item) => normalizeForVm(item, context));
  }
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [
        key,
        normalizeForVm(item, context),
      ]),
    );
  }
  return value;
}

function normalizeForNode(value) {
  if (ArrayBuffer.isView(value)) {
    return Buffer.from(value);
  }
  if (Array.isArray(value)) {
    return value.map(normalizeForNode);
  }
  return value;
}

class DirectSqlDriver {
  #database;
  #normalize;
  #transactionDepth = 0;
  #savepointSequence = 0;

  constructor(database, normalize) {
    this.#database = database;
    this.#normalize = normalize;
  }

  exec(sql) {
    this.#database.exec(sql);
  }

  prepare(sql) {
    const statement = this.#database.prepare(sql);
    return {
      run: (...parameters) =>
        statement.run(...parameters.map(normalizeForNode)),
      get: (...parameters) => {
        const row = statement.get(...parameters.map(normalizeForNode));
        return row === undefined ? undefined : this.#normalize(row);
      },
      all: (...parameters) =>
        statement
          .all(...parameters.map(normalizeForNode))
          .map((row) => this.#normalize(row)),
    };
  }

  transaction(operation) {
    if (this.#transactionDepth > 0) {
      return this.#runNestedTransaction(operation);
    }

    this.#database.exec('BEGIN IMMEDIATE');
    this.#transactionDepth = 1;
    try {
      const result = operation();
      this.#database.exec('COMMIT');
      return result;
    } catch (error) {
      this.#database.exec('ROLLBACK');
      throw error;
    } finally {
      this.#transactionDepth = 0;
    }
  }

  close() {}

  #runNestedTransaction(operation) {
    const savepoint = `spike_node_${++this.#savepointSequence}`;
    this.#database.exec(`SAVEPOINT ${savepoint}`);
    this.#transactionDepth += 1;
    try {
      const result = operation();
      this.#database.exec(`RELEASE SAVEPOINT ${savepoint}`);
      return result;
    } catch (error) {
      this.#database.exec(`ROLLBACK TO SAVEPOINT ${savepoint}`);
      this.#database.exec(`RELEASE SAVEPOINT ${savepoint}`);
      throw error;
    } finally {
      this.#transactionDepth -= 1;
    }
  }
}

directDriver = new DirectSqlDriver(database, (value) =>
  normalizeForVm(value, vmContext),
);
vm.runInContext(
  readFileSync(`${assetDirectory}/core.js`, 'utf8'),
  context,
  { filename: 'core.js' },
);
vm.runInContext(
  readFileSync(`${assetDirectory}/benchmark.js`, 'utf8'),
  context,
  { filename: 'benchmark.js' },
);

try {
  vm.runInContext('ChernovikBenchmark.run("node")', context, {
    filename: 'benchmark-run.js',
    timeout: 600_000,
  });
} finally {
  database.close();
}

function dispatch(rawRequest) {
  try {
    const request = JSON.parse(rawRequest);
    const parameters = (request.parameters ?? []).map(decodeParameter);
    let result;
    switch (request.operation) {
      case 'exec':
        database.exec(request.sql);
        result = null;
        break;
      case 'run': {
        const runResult = database
          .prepare(request.sql)
          .run(...parameters);
        result = {
          changes: Number(runResult.changes),
          lastInsertRowid: Number(runResult.lastInsertRowid),
        };
        break;
      }
      case 'get': {
        const row = database.prepare(request.sql).get(...parameters);
        result = row === undefined ? null : encodeValue(row);
        break;
      }
      case 'all':
        result = database
          .prepare(request.sql)
          .all(...parameters)
          .map(encodeValue);
        break;
      case 'transaction':
        if (request.action === 'begin') {
          database.exec(
            request.savepoint === undefined
              ? 'BEGIN IMMEDIATE'
              : `SAVEPOINT ${request.savepoint}`,
          );
        } else if (request.action === 'commit') {
          database.exec(
            request.savepoint === undefined
              ? 'COMMIT'
              : `RELEASE SAVEPOINT ${request.savepoint}`,
          );
        } else if (request.action === 'rollback') {
          if (request.savepoint === undefined) {
            database.exec('ROLLBACK');
          } else {
            database.exec(
              `ROLLBACK TO SAVEPOINT ${request.savepoint}; RELEASE SAVEPOINT ${request.savepoint}`,
            );
          }
        } else {
          throw new Error(`Unknown transaction action: ${request.action}`);
        }
        result = null;
        break;
      default:
        throw new Error(`Unknown SQL operation: ${request.operation}`);
    }
    return JSON.stringify({ result });
  } catch (error) {
    return JSON.stringify({
      error: error instanceof Error ? error.message : String(error),
    });
  }
}
