import { layoutSettingsSchema, type LayoutPreference } from '../shared/ipc.js';
import { defaultLayout } from '../shared/layout.js';

const layoutPrefix = '--chernovik-layout=';

export function resolveInitialLayoutArgument(
  args: readonly string[],
): LayoutPreference {
  const encoded = readArgument(args);
  if (encoded === undefined || !/^[A-Za-z0-9_-]*$/.test(encoded)) {
    return defaultLayout;
  }

  const remainder = encoded.length % 4;
  if (remainder === 1) {
    return defaultLayout;
  }

  try {
    const base64 = encoded.replaceAll('-', '+').replaceAll('_', '/');
    const json = atob(base64 + '='.repeat((4 - remainder) % 4));
    const parsed = layoutSettingsSchema.safeParse(JSON.parse(json));
    return parsed.success ? parsed.data : defaultLayout;
  } catch {
    return defaultLayout;
  }
}

function readArgument(args: readonly string[]): string | undefined {
  let value: string | undefined;
  for (const argument of args) {
    if (argument.startsWith(layoutPrefix)) {
      value = argument.slice(layoutPrefix.length);
    }
  }
  return value;
}
