export type ThemeName = 'dark' | 'light';

export const THEMES: readonly ThemeName[] = ['dark', 'light'];

export const PLATFORMS = ['darwin', 'win32', 'linux'] as const;

export type Platform = (typeof PLATFORMS)[number];

export interface KeplerBridge {
  readonly version: string;
  readonly platform: Platform;
  setTheme(theme: ThemeName): void;
}
