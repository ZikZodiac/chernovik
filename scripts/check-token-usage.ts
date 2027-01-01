import { readFile, readdir } from 'node:fs/promises';
import { dirname, extname, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

type Rule =
  | 'color'
  | 'dimension'
  | 'font-face'
  | 'font-family'
  | 'typography'
  | 'shadow'
  | 'radius'
  | 'layer'
  | 'opacity'
  | 'motion'
  | 'token-reference';

interface AllowlistEntry {
  file: string;
  rule: Rule;
  value: string;
  reason: string;
}
interface FontFaceToken {
  family: string;
  weightRange: string;
}
export interface TokenViolation {
  file: string;
  line: number;
  rule: Rule;
  value: string;
}

const scriptDirectory = dirname(fileURLToPath(import.meta.url));
const repositoryRoot = resolve(scriptDirectory, '..');
const sourceRoots = [
  'apps/desktop/src',
  'packages/editor/src',
  'packages/editor-host',
];
const sourceExtensions = new Set(['.css', '.html', '.svg', '.ts', '.tsx']);
const allowedReasons = new Set([
  '0',
  '100%',
  'auto',
  'inherit',
  'currentColor',
  'transparent',
  'calc',
  'min',
  'max',
  'clamp',
  'breakpoint',
  'third-party',
]);
const validRules = new Set<Rule>([
  'color',
  'dimension',
  'font-face',
  'font-family',
  'typography',
  'shadow',
  'radius',
  'layer',
  'opacity',
  'motion',
  'token-reference',
]);
const namedColors = new Set(
  `aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen`.split(
    ' ',
  ),
);
const styleProperties = new Map<string, Rule>([
  ['font', 'typography'],
  ['font-size', 'typography'],
  ['fontsize', 'typography'],
  ['font-weight', 'typography'],
  ['fontweight', 'typography'],
  ['line-height', 'typography'],
  ['lineheight', 'typography'],
  ['letter-spacing', 'typography'],
  ['letterspacing', 'typography'],
  ['font-family', 'font-family'],
  ['fontfamily', 'font-family'],
  ['box-shadow', 'shadow'],
  ['boxshadow', 'shadow'],
  ['border-radius', 'radius'],
  ['borderradius', 'radius'],
  ['z-index', 'layer'],
  ['zindex', 'layer'],
  ['opacity', 'opacity'],
  ['transition', 'motion'],
  ['transition-duration', 'motion'],
  ['transition-timing-function', 'motion'],
  ['animation', 'motion'],
  ['animation-duration', 'motion'],
  ['animation-timing-function', 'motion'],
  ['stroke-width', 'dimension'],
  ['strokewidth', 'dimension'],
  ['width', 'dimension'],
  ['height', 'dimension'],
  ['min-width', 'dimension'],
  ['minwidth', 'dimension'],
  ['max-width', 'dimension'],
  ['maxwidth', 'dimension'],
  ['min-height', 'dimension'],
  ['minheight', 'dimension'],
  ['max-height', 'dimension'],
  ['maxheight', 'dimension'],
  ['gap', 'dimension'],
  ['row-gap', 'dimension'],
  ['rowgap', 'dimension'],
  ['column-gap', 'dimension'],
  ['columngap', 'dimension'],
  ['padding', 'dimension'],
  ['padding-block', 'dimension'],
  ['paddingblock', 'dimension'],
  ['padding-inline', 'dimension'],
  ['paddinginline', 'dimension'],
  ['margin', 'dimension'],
  ['margin-block', 'dimension'],
  ['marginblock', 'dimension'],
  ['margin-inline', 'dimension'],
  ['margininline', 'dimension'],
  ['size', 'dimension'],
]);

export function validateAllowlist(value: unknown): AllowlistEntry[] {
  if (!Array.isArray(value) || value.length > 15) {
    throw new Error('Token allowlist must be an array of at most 15 entries.');
  }

  return value.map((entry, index) => {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
      throw new Error(`Token allowlist entry ${index + 1} must be an object.`);
    }
    const record = entry as Record<string, unknown>;
    const { file, rule, value: literal, reason } = record;
    if (
      typeof file !== 'string' ||
      file.length === 0 ||
      file.startsWith('/') ||
      file.includes('\\') ||
      file.split('/').includes('..') ||
      /[*?]/.test(file) ||
      typeof rule !== 'string' ||
      !validRules.has(rule as Rule) ||
      typeof literal !== 'string' ||
      literal.length === 0 ||
      typeof reason !== 'string' ||
      !allowedReasons.has(reason) ||
      !allowlistReasonMatchesValue(reason, rule as Rule, literal)
    ) {
      throw new Error(
        `Token allowlist entry ${index + 1} must have an explicit file, rule, value and approved reason.`,
      );
    }
    return { file, rule: rule as Rule, value: literal, reason };
  });
}

function allowlistReasonMatchesValue(
  reason: string,
  rule: Rule,
  value: string,
): boolean {
  if (reason === 'third-party') {
    return true;
  }
  if (
    reason === 'calc' ||
    reason === 'min' ||
    reason === 'max' ||
    reason === 'clamp'
  ) {
    return (
      value.toLowerCase().startsWith(`${reason}(`) &&
      /var\(\s*--chernovik-[\w-]+\s*\)/i.test(value)
    );
  }
  if (reason === 'breakpoint') {
    return rule === 'dimension' && /^\d+(?:\.\d+)?(?:px|rem|em)$/i.test(value);
  }
  return value.toLowerCase() === reason.toLowerCase();
}

function isBreakpointQuery(source: string, offset: number): boolean {
  const prefix = source.slice(0, offset);
  const breakpointStart = Math.max(
    prefix.lastIndexOf('@media'),
    prefix.lastIndexOf('@container'),
  );
  if (breakpointStart < 0 || breakpointStart < prefix.lastIndexOf('}')) {
    return false;
  }
  const blockStart = source.indexOf('{', breakpointStart);
  return blockStart > offset;
}

export function auditTokenSource(
  file: string,
  source: string,
  fontFamilies: readonly string[],
  tokenVariables: readonly string[],
  allowlist: readonly AllowlistEntry[] = [],
  fontFaceTokens: readonly FontFaceToken[] = [],
): TokenViolation[] {
  const violations: TokenViolation[] = [];
  const sourceWithoutComments = source.replace(
    /\/\*[\s\S]*?\*\/|(^|\s)\/\/[^\n]*/g,
    (match) => match.replace(/[^\n]/g, ' '),
  );
  const add = (rule: Rule, value: string, offset: number): void => {
    const exception = allowlist.find(
      (entry) =>
        entry.file === file && entry.rule === rule && entry.value === value,
    );
    if (
      exception &&
      (exception.reason !== 'breakpoint' ||
        isBreakpointQuery(sourceWithoutComments, offset))
    ) {
      return;
    }
    const line = source.slice(0, offset).split('\n').length;
    if (
      violations.some(
        (violation) =>
          violation.line === line &&
          violation.rule === rule &&
          violation.value === value,
      )
    ) {
      return;
    }
    violations.push({ file, line, rule, value });
  };

  const sourceWithoutFontFaces = sourceWithoutComments.replace(
    /@font-face\s*\{([^}]*)\}/gi,
    (block, body: string, offset: number) => {
      const familyMatch =
        /\bfont-family\s*:\s*(['"]?)([^;'"\s][^;]*?)\1\s*;/i.exec(body);
      const family = familyMatch?.[2]?.trim();
      if (family && !fontFamilies.includes(family)) {
        const familyOffset =
          offset + block.indexOf(body) + (familyMatch?.index ?? 0);
        add('font-face', family, familyOffset);
      }
      const weightMatch = /\bfont-weight\s*:\s*([^;]+);/i.exec(body);
      const weightRange = weightMatch?.[1]?.trim();
      if (
        family &&
        fontFamilies.includes(family) &&
        weightRange &&
        fontFaceTokens.length > 0 &&
        !fontFaceTokens.some(
          (token) =>
            token.family === family && token.weightRange === weightRange,
        )
      ) {
        const weightOffset =
          offset + block.indexOf(body) + (weightMatch?.index ?? 0);
        add('font-face', weightRange, weightOffset);
      }
      return block.replace(/[^\n]/g, ' ');
    },
  );
  const declaredVariables = new Set(
    [...sourceWithoutFontFaces.matchAll(/(--chernovik-[\w-]+)\s*:/g)].map(
      ([, name]) => name,
    ),
  );
  for (const match of sourceWithoutFontFaces.matchAll(
    /var\(\s*(--chernovik-[\w-]+)/g,
  )) {
    const name = match[1] ?? '';
    if (!tokenVariables.includes(name) && !declaredVariables.has(name)) {
      add('token-reference', name, match.index);
    }
  }

  for (const match of sourceWithoutFontFaces.matchAll(
    /#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})\b/gi,
  )) {
    add('color', match[0], match.index);
  }
  for (const match of sourceWithoutFontFaces.matchAll(
    /\b(?:rgb|rgba|hsl|hsla)\s*\([^)]*\)/gi,
  )) {
    add('color', match[0], match.index);
  }
  for (const match of findFunctionCalls(sourceWithoutFontFaces, 'color-mix')) {
    if (
      !/var\(\s*--chernovik-[\w-]+\s*\)/i.test(match.value) ||
      hasNamedColor(match.value)
    ) {
      add('color', match.value, match.index);
    }
  }

  const colorDeclaration =
    /\b(?:color|background|background-color|border(?:-[a-z-]+)?|outline(?:-color)?|fill|stroke|caret-color)\s*:\s*([^;{}\n]+)/gi;
  for (const match of sourceWithoutFontFaces.matchAll(colorDeclaration)) {
    const named = findNamedColor(match[1] ?? '');
    if (named) {
      add('color', named, match.index + match[0].indexOf(match[1] ?? ''));
    }
  }
  const customProperty = /--[\w-]+\s*:\s*([^;{}\n]+)/g;
  for (const match of sourceWithoutFontFaces.matchAll(customProperty)) {
    const named = findNamedColor(match[1] ?? '');
    if (named) {
      add('color', named, match.index + match[0].indexOf(match[1] ?? ''));
    }
  }
  const colorAttribute =
    /\b(?:color|backgroundColor|fill|stroke)\s*=\s*(['"])(.*?)\1/gi;
  for (const match of sourceWithoutFontFaces.matchAll(colorAttribute)) {
    const value = match[2] ?? '';
    const named = findNamedColor(value);
    if (named) {
      add('color', named, match.index);
    }
  }
  const themeColorMeta =
    /<meta\b(?=[^>]*\bname\s*=\s*['"]theme-color['"])[^>]*\bcontent\s*=\s*['"]([^'"]+)['"][^>]*>/gi;
  for (const match of sourceWithoutFontFaces.matchAll(themeColorMeta)) {
    const value = match[1] ?? '';
    const named = findNamedColor(value);
    if (named) {
      add('color', named, match.index);
    }
  }

  const dimensionPattern = /\b(\d+(?:\.\d+)?)(px|rem|em|%)\b/gi;
  for (const match of sourceWithoutFontFaces.matchAll(dimensionPattern)) {
    const number = Number(match[1]);
    if (
      number !== 0 &&
      match[0] !== '100%' &&
      !isInsideTokenMath(sourceWithoutFontFaces, match.index)
    ) {
      add('dimension', match[0], match.index);
    }
  }
  if (file.endsWith('.svg')) {
    const svgDimensions =
      /\b(?:width|height|rx|ry|r|stroke-width)\s*=\s*(['"])([^'"]+)\1/gi;
    for (const match of sourceWithoutFontFaces.matchAll(svgDimensions)) {
      const value = match[2]?.trim();
      if (value && value !== '0' && value !== '100%' && value !== 'auto') {
        add('dimension', value, match.index);
      }
    }
  }

  const declarations = /\b([\w-]+)\s*:\s*([^;{}]+)/g;
  const centralLayoutLimits = file.endsWith(
    'apps/desktop/src/shared/layout.ts',
  );
  for (const match of sourceWithoutFontFaces.matchAll(declarations)) {
    const property = match[1]?.toLowerCase();
    const rule = property ? styleProperties.get(property) : undefined;
    const value = match[2]?.trim();
    if (
      rule &&
      value &&
      !(rule === 'dimension' && centralLayoutLimits) &&
      violatesStyleRule(rule, value)
    ) {
      add(rule, value, match.index + match[0].indexOf(value));
    }
  }

  const jsxStyle =
    /\b(fontSize|fontWeight|lineHeight|letterSpacing|fontFamily|boxShadow|borderRadius|zIndex|opacity|transition|animation|strokeWidth|width|height|minWidth|maxWidth|minHeight|maxHeight|gap|rowGap|columnGap|padding|paddingBlock|paddingInline|margin|marginBlock|marginInline|size)\s*=\s*\{?\s*([^}>"']+)/g;
  for (const match of sourceWithoutFontFaces.matchAll(jsxStyle)) {
    const property = match[1]?.toLowerCase();
    const rule = property ? styleProperties.get(property) : undefined;
    const value = match[2]?.trim();
    if (rule && value && violatesStyleRule(rule, value)) {
      add(rule, value, match.index + match[0].indexOf(value));
    }
  }
  if (file.endsWith('.ts') || file.endsWith('.tsx')) {
    const rawDimension =
      /(?:^|[,{;\s])((?:width|height|rowHeight|columnWidth|panelWidth|editorMinWidth|viewportWidth|viewportHeight|splitterWidth|indentStep|(?:row|item|navigation|list|panel|column|editor|window|viewport|splitter|marker|icon|font|border|selection|attachment|title|excerpt|date|line)[\w]*(?:Width|Height|Size|Radius|Indent|Gap|Padding|Margin|Offset|LineHeight|LineWidth|StrokeWidth)))\s*(?:=|:)\s*(\d+(?:\.\d+)?)(?![\w.])/gim;
    for (const match of sourceWithoutFontFaces.matchAll(rawDimension)) {
      if (!centralLayoutLimits) {
        const value = match[2] ?? '';
        if (Number(value) !== 0) {
          add('dimension', value, match.index);
        }
      }
    }
  }

  return violations;
}

function violatesStyleRule(rule: Rule, value: string): boolean {
  if (rule === 'dimension') {
    if (
      /^(?:0|100%|auto|inherit)(?:\s*!important)?$/i.test(value) ||
      /var\(/i.test(value) ||
      /\b(?:calc|min|max|clamp)\s*\([^)]*var\(/i.test(value)
    ) {
      return false;
    }
    return /^\d+(?:\.\d+)?$/.test(value);
  }
  if (rule === 'motion') {
    const literalParts = value.replace(/var\([^)]*\)/gi, '');
    return (
      /\b\d+(?:\.\d+)?(?:ms|s)\b/i.test(literalParts) ||
      /\b(?:linear|ease(?:-in|-out|-in-out)?|step-start|step-end)\b|(?:cubic-bezier|steps?)\s*\(/i.test(
        literalParts,
      )
    );
  }
  if (
    rule === 'opacity' &&
    /^(?:0(?:\.0+)?|1(?:\.0+)?)(?:\s*!important)?$/.test(value)
  ) {
    return false;
  }
  if (
    /^(?:0|100%|auto|inherit|currentColor|transparent|none|initial|unset)(?:\s*!important)?$/i.test(
      value,
    )
  ) {
    return false;
  }
  if (/var\(\s*--chernovik-[\w-]+\s*\)/i.test(value)) {
    return false;
  }
  if (
    /\b(?:calc|min|max|clamp)\s*\([^)]*var\(\s*--chernovik-[\w-]+\s*\)/i.test(
      value,
    )
  ) {
    return false;
  }
  return true;
}

function isInsideTokenMath(source: string, offset: number): boolean {
  const prefix = source.slice(0, offset);
  const functions = [...prefix.matchAll(/\b(?:calc|min|max|clamp)\s*\(/gi)];
  for (let index = functions.length - 1; index >= 0; index -= 1) {
    const candidate = functions[index];
    if (candidate?.index === undefined) {
      continue;
    }
    const opening = prefix.indexOf('(', candidate.index);
    let depth = 1;
    for (let cursor = opening + 1; cursor < source.length; cursor += 1) {
      if (source[cursor] === '(') depth += 1;
      if (source[cursor] === ')') depth -= 1;
      if (depth === 0) {
        const expression = source.slice(opening + 1, cursor);
        if (
          cursor >= offset &&
          /var\(\s*--chernovik-[\w-]+\s*\)/i.test(expression)
        ) {
          return true;
        }
        break;
      }
    }
  }
  return false;
}

function findNamedColor(value: string): string | undefined {
  const match = [...value.matchAll(/\b[a-z]+\b/gi)].find(([word]) =>
    namedColors.has((word ?? '').toLowerCase()),
  );
  return match?.[0];
}

function findFunctionCalls(
  source: string,
  name: string,
): Array<{ index: number; value: string }> {
  const calls: Array<{ index: number; value: string }> = [];
  const pattern = new RegExp(`\\b${name}\\s*\\(`, 'gi');
  for (const match of source.matchAll(pattern)) {
    if (match.index === undefined) {
      continue;
    }
    const opening = source.indexOf('(', match.index);
    let depth = 1;
    for (let cursor = opening + 1; cursor < source.length; cursor += 1) {
      if (source[cursor] === '(') depth += 1;
      if (source[cursor] === ')') depth -= 1;
      if (depth === 0) {
        calls.push({
          index: match.index,
          value: source.slice(match.index, cursor + 1),
        });
        break;
      }
    }
  }
  return calls;
}

function hasNamedColor(value: string): boolean {
  return findNamedColor(value) !== undefined;
}

async function collectSourceFiles(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const paths = await Promise.all(
    entries.map(async (entry) => {
      if (
        entry.isDirectory() &&
        ['node_modules', 'dist', 'out', 'test', 'tests', '__tests__'].includes(
          entry.name,
        )
      ) {
        return [];
      }
      const path = resolve(directory, entry.name);
      if (entry.isDirectory()) {
        return collectSourceFiles(path);
      }
      return sourceExtensions.has(extname(path)) ? [path] : [];
    }),
  );
  return paths.flat().sort();
}

async function lintRepository(): Promise<void> {
  const tokenSource: unknown = JSON.parse(
    await readFile(
      resolve(repositoryRoot, 'packages/tokens/tokens.json'),
      'utf8',
    ),
  ) as { font?: Record<string, string> };
  const allowlistSource: unknown = JSON.parse(
    await readFile(
      resolve(repositoryRoot, 'scripts/token-usage-allowlist.json'),
      'utf8',
    ),
  );
  const allowlist = validateAllowlist(allowlistSource);
  const files = (
    await Promise.all(
      sourceRoots.map((path) =>
        collectSourceFiles(resolve(repositoryRoot, path)),
      ),
    )
  ).flat();
  const fontFaceTokens = readFontFaceTokens(tokenSource);
  const fontFamilies = fontFaceTokens.map((font) => font.family);
  const tokenVariables = listTokenVariables(tokenSource);
  const sources = await Promise.all(
    files.map(async (path) => ({
      path,
      source: await readFile(path, 'utf8'),
    })),
  );
  const declaredVariables = sources.flatMap(({ source }) =>
    [
      ...source
        .replace(/\/\*[\s\S]*?\*\/|(^|\s)\/\/[^\n]*/g, (match) =>
          match.replace(/[^\n]/g, ' '),
        )
        .matchAll(/(--chernovik-[\w-]+)\s*:/g),
    ].flatMap(([, name]) => (name ? [name] : [])),
  );
  const availableVariables = [...tokenVariables, ...declaredVariables];
  const violations: TokenViolation[] = [];

  for (const { path, source } of sources) {
    const file = relative(repositoryRoot, path).split(sep).join('/');
    violations.push(
      ...auditTokenSource(
        file,
        source,
        fontFamilies,
        availableVariables,
        allowlist,
        fontFaceTokens,
      ),
    );
  }

  function readFontFaceTokens(value: unknown): FontFaceToken[] {
    if (
      typeof value !== 'object' ||
      value === null ||
      !('font' in value) ||
      typeof value.font !== 'object' ||
      value.font === null
    ) {
      throw new Error('tokens.json must define font.sans and font.mono.');
    }
    const font = value.font;
    if (
      !('sans' in font) ||
      typeof font.sans !== 'string' ||
      !('mono' in font) ||
      typeof font.mono !== 'string' ||
      !('sans-weight-range' in font) ||
      typeof font['sans-weight-range'] !== 'string' ||
      !('mono-weight-range' in font) ||
      typeof font['mono-weight-range'] !== 'string' ||
      !/^\d+\s+\d+$/.test(font['sans-weight-range']) ||
      !/^\d+\s+\d+$/.test(font['mono-weight-range'])
    ) {
      throw new Error(
        'tokens.json must define sans and mono families and weight ranges.',
      );
    }
    return [
      { family: font.sans, weightRange: font['sans-weight-range'] },
      { family: font.mono, weightRange: font['mono-weight-range'] },
    ];
  }

  function listTokenVariables(value: unknown): string[] {
    if (typeof value !== 'object' || value === null) {
      throw new Error('tokens.json must contain an object.');
    }
    const tokens = value as Record<string, unknown>;
    const keys = (section: string): string[] => {
      const values = tokens[section];
      if (typeof values !== 'object' || values === null) {
        throw new Error(`tokens.json must define the "${section}" section.`);
      }
      return Object.keys(values);
    };
    return [
      ...keys('color'),
      ...keys('space'),
      ...keys('radius'),
      ...keys('font').map((name) => `font-${name}`),
      ...keys('type').flatMap((name) => [
        `type-${name}-size`,
        `type-${name}-line-height`,
        `type-${name}-weight`,
        `type-${name}-font`,
      ]),
      ...keys('icon').map((name) => `icon-${name}`),
      ...keys('stroke').map((name) => `stroke-${name}`),
      ...keys('opacity').map((name) => `opacity-${name}`),
      ...keys('layer').map((name) => `layer-${name}`),
      ...keys('motion').map((name) => `motion-${name}`),
      ...keys('shadow').map((name) => `shadow-${name}`),
    ].map((name) => `--chernovik-${name}`);
  }

  if (violations.length > 0) {
    for (const violation of violations) {
      console.error(
        `${violation.file}:${violation.line}: ${violation.rule}: ${violation.value}`,
      );
    }
    throw new Error(
      `Проверка токенов: найдено нарушений — ${violations.length}; белый список — ${allowlist.length}.`,
    );
  }

  console.log(
    `Проверка токенов: пройдена; файлов — ${files.length}, нарушений — 0, записей белого списка — ${allowlist.length}.`,
  );
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  lintRepository().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
