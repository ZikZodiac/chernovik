export function splitSchemaStatements(sql: string): string[] {
  const statements: string[] = [];
  let currentLines: string[] = [];

  for (const line of sql.split(/\r?\n/u)) {
    if (line === '--#') {
      const statement = currentLines.join('\n').trim();
      if (statement.length === 0) {
        throw new Error(
          'Schema statement separator follows an empty statement.',
        );
      }
      statements.push(statement);
      currentLines = [];
    } else {
      currentLines.push(line);
    }
  }

  if (currentLines.some((line) => line.trim().length > 0)) {
    throw new Error(
      'Every schema statement must end with a --# separator line.',
    );
  }

  return statements;
}
