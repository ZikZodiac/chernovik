// @vitest-environment jsdom

import { cleanup, render } from '@testing-library/react';
import { Sun } from 'lucide-react';
import { afterEach, describe, expect, it } from 'vitest';

import { Icon } from '../src/renderer/ui/Icon.js';

afterEach(cleanup);

describe('Icon', () => {
  it('uses the shared base-size token class and hides decorative icons', () => {
    const { container } = render(<Icon icon={Sun} />);
    const icon = container.querySelector('svg');

    expect(icon?.classList.contains('icon--base')).toBe(true);
    expect(icon?.getAttribute('aria-hidden')).toBe('true');
  });
});
