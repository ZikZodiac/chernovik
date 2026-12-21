import {
  effectiveThemeSchema,
  themePreferenceSchema,
  type EffectiveTheme,
  type ThemePreference,
} from '../shared/ipc.js';

const initialThemePrefix = '--chernovik-initial-theme=';
const themePreferencePrefix = '--chernovik-theme-preference=';

export interface InitialThemeArguments {
  initialTheme: EffectiveTheme;
  themePreference: ThemePreference;
}

export function resolveInitialThemeArguments(
  args: readonly string[],
  systemTheme: EffectiveTheme,
): InitialThemeArguments {
  const preference = themePreferenceSchema.safeParse(
    readArgument(args, themePreferencePrefix),
  );
  if (!preference.success) {
    return { initialTheme: systemTheme, themePreference: 'system' };
  }

  if (preference.data !== 'system') {
    return {
      initialTheme: preference.data,
      themePreference: preference.data,
    };
  }

  const initialTheme = effectiveThemeSchema.safeParse(
    readArgument(args, initialThemePrefix),
  );
  return {
    initialTheme: initialTheme.success ? initialTheme.data : systemTheme,
    themePreference: 'system',
  };
}

function readArgument(
  args: readonly string[],
  prefix: string,
): string | undefined {
  let value: string | undefined;
  for (const argument of args) {
    if (argument.startsWith(prefix)) {
      value = argument.slice(prefix.length);
    }
  }
  return value;
}
