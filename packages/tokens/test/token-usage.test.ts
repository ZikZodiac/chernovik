import { describe, expect, it } from 'vitest';

import {
  auditTokenSource,
  validateAllowlist,
} from '../../../scripts/check-token-usage.ts';

const fontFamilies = ['Inter', 'JetBrains Mono'];
const fontFaceTokens = [
  { family: 'Inter', weightRange: '100 900' },
  { family: 'JetBrains Mono', weightRange: '100 800' },
];
const tokenVariables = [
  '--chernovik-text-primary',
  '--chernovik-space-4',
  '--chernovik-font-sans',
  '--chernovik-font-fallback-sans',
  '--chernovik-motion-hover',
  '--chernovik-motion-easing',
];

describe('token usage audit', () => {
  it('accepts token references and explicit zero/currentColor values', () => {
    const source = `
      .surface {
        color: currentColor;
        border: 0 solid transparent;
        width: calc(100% - var(--chernovik-space-4));
        font-family: var(--chernovik-font-sans);
        opacity: 0;
        transition: opacity var(--chernovik-motion-hover) var(--chernovik-motion-easing);
      }
    `;

    expect(
      auditTokenSource('styles.css', source, fontFamilies, tokenVariables),
    ).toEqual([]);
  });

  it('rejects literal colors, dimensions, typography and visual effects', () => {
    const source = `
      .surface {
        color: #fff;
        background: red;
        padding: 4px;
        font-size: 15px;
        width: 50%;
        z-index: 3;
        opacity: 0.32;
        box-shadow: 0 2px 4px rgba(0, 0, 0, 0.2);
        transition: all 200ms ease;
      }
    `;
    const violations = auditTokenSource(
      'styles.css',
      source,
      fontFamilies,
      tokenVariables,
    );

    expect(violations.map(({ rule }) => rule)).toEqual(
      expect.arrayContaining([
        'color',
        'dimension',
        'typography',
        'layer',
        'opacity',
        'shadow',
        'motion',
      ]),
    );
  });

  it('rejects hardcoded editor CSS and TypeScript dimensions and colors', () => {
    const editorCss =
      '.cm-editor { padding-inline-start: 40px; color: #242321; }';
    const editorTypeScript =
      "marker.style.setProperty('width', '36px'); const markerWidth = 36;";

    expect(
      auditTokenSource(
        'packages/editor/src/editor.css',
        editorCss,
        fontFamilies,
        tokenVariables,
      ),
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ rule: 'dimension', value: '40px' }),
        expect.objectContaining({ rule: 'color', value: '#242321' }),
      ]),
    );
    expect(
      auditTokenSource(
        'packages/editor/src/list-decorations.ts',
        editorTypeScript,
        fontFamilies,
        tokenVariables,
      ),
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ rule: 'dimension', value: '36px' }),
        expect.objectContaining({ rule: 'dimension', value: '36' }),
      ]),
    );
  });

  it('rejects references to names that are not generated tokens', () => {
    expect(
      auditTokenSource(
        'styles.css',
        '.surface { color: var(--chernovik-text-priamry); }',
        fontFamilies,
        tokenVariables,
      ),
    ).toMatchObject([
      { rule: 'token-reference', value: '--chernovik-text-priamry' },
    ]);
  });

  it('rejects raw TypeScript layout dimensions outside layoutLimits', () => {
    const source =
      'const rowHeight = 32;\nconst viewportWidth = 1280;\nconst noteListPageSize = 100;';

    expect(
      auditTokenSource('src/layout.ts', source, fontFamilies, tokenVariables),
    ).toMatchObject([
      { rule: 'dimension', value: '32' },
      { rule: 'dimension', value: '1280' },
    ]);
    expect(
      auditTokenSource(
        'apps/desktop/src/shared/layout.ts',
        'const layoutLimits = { window: { width: 1280 } };',
        fontFamilies,
        tokenVariables,
      ),
    ).toEqual([]);
  });

  it('rejects named colors inside color-mix expressions', () => {
    const source =
      '.surface { background: color-mix(in srgb, var(--chernovik-text-primary), blue); }';

    expect(
      auditTokenSource('styles.css', source, fontFamilies, tokenVariables),
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          rule: 'color',
          value: 'color-mix(in srgb, var(--chernovik-text-primary), blue)',
        }),
        expect.objectContaining({ rule: 'color', value: 'blue' }),
      ]),
    );
  });

  it('scans inline JSX, SVG attributes and the HTML theme color', () => {
    const source = `
      <meta name="theme-color" content="white" />
      <svg fill="#fff" width="24" stroke-width="1.5" style={{ width: '12px', color: 'red' }} />
    `;

    const violations = auditTokenSource(
      'Icon.svg',
      source,
      fontFamilies,
      tokenVariables,
    );

    expect(violations.map(({ rule }) => rule)).toEqual(
      expect.arrayContaining(['color', 'dimension']),
    );
    expect(violations.map(({ value }) => value)).toEqual(
      expect.arrayContaining(['24', '1.5', '12px']),
    );
  });

  it('checks font-face family names against the tokens', () => {
    const validFontFace = `@font-face { font-family: 'Inter'; font-weight: 100 900; }`;
    const invalidFontFace = `@font-face { font-family: 'Unlisted'; font-weight: 100 900; }`;

    expect(
      auditTokenSource(
        'fonts.css',
        validFontFace,
        fontFamilies,
        tokenVariables,
        [],
        fontFaceTokens,
      ),
    ).toEqual([]);
    expect(
      auditTokenSource(
        'fonts.css',
        invalidFontFace,
        fontFamilies,
        tokenVariables,
        [],
        fontFaceTokens,
      ),
    ).toMatchObject([{ rule: 'font-face', value: 'Unlisted' }]);
    expect(
      auditTokenSource(
        'fonts.css',
        `@font-face { font-family: 'Inter'; font-weight: 100 800; }`,
        fontFamilies,
        tokenVariables,
        [],
        fontFaceTokens,
      ),
    ).toMatchObject([{ rule: 'font-face', value: '100 800' }]);
  });

  it('applies allowlist records only to an exact file, rule and value', () => {
    const allowlist = validateAllowlist([
      {
        file: 'styles.css',
        rule: 'dimension',
        value: '2px',
        reason: 'third-party',
      },
    ]);

    expect(
      auditTokenSource(
        'styles.css',
        '.external { width: 2px; }',
        fontFamilies,
        tokenVariables,
        allowlist,
      ),
    ).toEqual([]);
    expect(
      auditTokenSource(
        'other.css',
        '.external { width: 2px; }',
        fontFamilies,
        tokenVariables,
        allowlist,
      ),
    ).toMatchObject([{ rule: 'dimension', value: '2px' }]);
  });

  it('only exempts breakpoint dimensions in media and container query conditions', () => {
    const allowlist = validateAllowlist([
      {
        file: 'styles.css',
        rule: 'dimension',
        value: '720px',
        reason: 'breakpoint',
      },
    ]);

    expect(
      auditTokenSource(
        'styles.css',
        '@media (min-width: 720px) { .surface { color: currentColor; } }',
        fontFamilies,
        tokenVariables,
        allowlist,
      ),
    ).toEqual([]);
    expect(
      auditTokenSource(
        'styles.css',
        '@container editor-header (max-width: 720px) { .surface { color: currentColor; } }',
        fontFamilies,
        tokenVariables,
        allowlist,
      ),
    ).toEqual([]);
    expect(
      auditTokenSource(
        'styles.css',
        '.surface { width: 720px; }',
        fontFamilies,
        tokenVariables,
        allowlist,
      ),
    ).toMatchObject([{ rule: 'dimension', value: '720px' }]);
  });

  it('requires an approved reason and caps allowlist entries at 15', () => {
    expect(() =>
      validateAllowlist([
        {
          file: 'styles.css',
          rule: 'dimension',
          value: '2px',
          reason: 'because',
        },
      ]),
    ).toThrow('approved reason');
    expect(() =>
      validateAllowlist(Array.from({ length: 16 }, () => ({}))),
    ).toThrow('at most 15 entries');
  });

  it('rejects allowlist reasons that do not match the exempted value', () => {
    expect(() =>
      validateAllowlist([
        {
          file: 'styles.css',
          rule: 'color',
          value: '#fff',
          reason: 'currentColor',
        },
      ]),
    ).toThrow('approved reason');
    expect(() =>
      validateAllowlist([
        {
          file: 'styles.css',
          rule: 'dimension',
          value: '2px',
          reason: 'calc',
        },
      ]),
    ).toThrow('approved reason');
  });
});
