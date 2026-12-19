export interface ThemeColors {
  bg: string;
  surface: string;
  surfaceAlt: string;
  border: string;
  text: string;
  textMuted: string;
  accent: string;
  accentText: string;
  danger: string;
  success: string;
  warning: string;
}

export const DARK_THEME: ThemeColors = {
  bg: '#000000',
  surface: '#0C0C0C',
  surfaceAlt: '#171717',
  border: '#262626',
  text: '#FFFFFF',
  textMuted: '#8E8E93',
  accent: '#FFFFFF',
  accentText: '#000000',
  danger: '#FFFFFF',
  success: '#FFFFFF',
  warning: '#A3A3A3',
};

export const LIGHT_THEME: ThemeColors = {
  bg: '#FFFFFF',
  surface: '#F7F7F7',
  surfaceAlt: '#ECECEC',
  border: '#DFDFDF',
  text: '#000000',
  textMuted: '#666666',
  accent: '#000000',
  accentText: '#FFFFFF',
  danger: '#000000',
  success: '#000000',
  warning: '#555555',
};

export function getTheme(darkMode: boolean): ThemeColors {
  return darkMode ? DARK_THEME : LIGHT_THEME;
}
