import {
  defaultNavigationStartup,
  navigationStartupSchema,
  type NavigationStartupSettings,
} from '../shared/ipc.js';

const navigationPrefix = '--chernovik-navigation=';

export function resolveInitialNavigationArgument(
  args: readonly string[],
): NavigationStartupSettings {
  const encoded = readArgument(args);
  if (encoded === undefined || !/^[A-Za-z0-9_-]*$/u.test(encoded)) {
    return defaultNavigationStartup;
  }

  const remainder = encoded.length % 4;
  if (remainder === 1) {
    return defaultNavigationStartup;
  }

  try {
    const base64 = encoded.replaceAll('-', '+').replaceAll('_', '/');
    const json = atob(base64 + '='.repeat((4 - remainder) % 4));
    const parsed = navigationStartupSchema.safeParse(JSON.parse(json));
    return parsed.success ? parsed.data : defaultNavigationStartup;
  } catch {
    return defaultNavigationStartup;
  }
}

function readArgument(args: readonly string[]): string | undefined {
  let value: string | undefined;
  for (const argument of args) {
    if (argument.startsWith(navigationPrefix)) {
      value = argument.slice(navigationPrefix.length);
    }
  }
  return value;
}
