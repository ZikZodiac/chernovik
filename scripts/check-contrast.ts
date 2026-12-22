import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  auditContrast,
  contrastPairCount,
  type ContrastTokens,
} from '../apps/desktop/src/shared/contrast.ts';

function main(): void {
  const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const tokensPath = resolve(repositoryRoot, 'packages/tokens/tokens.json');
  const tokens = JSON.parse(readFileSync(tokensPath, 'utf8')) as ContrastTokens;
  const results = auditContrast(tokens);
  const failures = results.filter((result) => !result.knownException);

  for (const result of results) {
    const level = result.knownException ? 'ПРЕДУПРЕЖДЕНИЕ' : 'ОШИБКА';
    const note = result.knownException ? ' — ждёт решения по дизайну' : '';
    console.log(`${level}: ${formatResult(result)}${note}`);
  }

  if (failures.length > 0) {
    process.exitCode = 1;
    console.error(`Проверка контраста: новых нарушений — ${failures.length}.`);
    return;
  }

  console.log(
    `Проверка контраста: пройдена; пар проверено — ${contrastPairCount}, известных исключений — ${results.length}.`,
  );
}

function formatResult(
  result: ReturnType<typeof auditContrast>[number],
): string {
  const ratio = result.ratio.toFixed(2);
  const expected = `${result.foregroundValue} / ${result.backgroundValue}`;
  const threshold = `${result.threshold}:1`;
  return `${result.theme}: ${result.foreground} on ${result.background} = ${ratio}:1 (порог ${threshold}; ${expected})`;
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main();
}
