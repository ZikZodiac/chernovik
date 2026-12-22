import {
  defaultListViewSettings,
  listViewStartupSchema,
  type ListViewSettings,
} from '../shared/ipc.js';

const listViewPrefix = '--chernovik-list-view=';

export function resolveInitialListViewArgument(
  args: readonly string[],
): ListViewSettings {
  const encoded = readArgument(args);
  if (encoded === undefined || !/^[A-Za-z0-9_-]*$/u.test(encoded)) {
    return defaultListViewSettings;
  }

  const remainder = encoded.length % 4;
  if (remainder === 1) {
    return defaultListViewSettings;
  }

  try {
    const base64 = encoded.replaceAll('-', '+').replaceAll('_', '/');
    const json = atob(base64 + '='.repeat((4 - remainder) % 4));
    const parsed = listViewStartupSchema.safeParse(JSON.parse(json));
    return parsed.success ? parsed.data : defaultListViewSettings;
  } catch {
    return defaultListViewSettings;
  }
}

function readArgument(args: readonly string[]): string | undefined {
  let value: string | undefined;
  for (const argument of args) {
    if (argument.startsWith(listViewPrefix)) {
      value = argument.slice(listViewPrefix.length);
    }
  }
  return value;
}
