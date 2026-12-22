import { describe, expect, it } from 'vitest';

import { defaultLayout } from '../src/shared/layout.js';
import { resolveInitialLayoutArgument } from '../src/preload/layout-arguments.js';

function encodeLayout(value: unknown): string {
  return Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');
}

describe('resolveInitialLayoutArgument', () => {
  it('uses a valid encoded layout', () => {
    const layout = { ...defaultLayout, navigationVisible: false };

    expect(
      resolveInitialLayoutArgument([
        `--chernovik-layout=${encodeLayout(layout)}`,
      ]),
    ).toEqual(layout);
  });

  it.each([
    ['missing argument', []],
    ['malformed base64', ['--chernovik-layout=%%%']],
    ['malformed JSON', ['--chernovik-layout=eyJ']],
    [
      'extra fields',
      [
        `--chernovik-layout=${encodeLayout({
          ...defaultLayout,
          extra: true,
        })}`,
      ],
    ],
    [
      'out-of-range widths',
      [
        `--chernovik-layout=${encodeLayout({
          ...defaultLayout,
          navigationWidth: 1,
        })}`,
      ],
    ],
  ])('falls back to defaults for %s', (_description, args) => {
    expect(resolveInitialLayoutArgument(args)).toEqual(defaultLayout);
  });
});
