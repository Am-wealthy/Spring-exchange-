export type ThemePreference = 'light' | 'dark' | 'system';
export type EffectiveTheme = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'gpc_theme_mode_v1';

export const CHURCH_LOGO_PALETTE = {
  navy: '#0B1340',
  navyElevated: '#14205C',
  navyDeep: '#060A24',
  green: '#4CC417',
  greenBright: '#6BE33A',
  greenText: '#2A7D0E',
  white: '#FFFFFF',
  canvasLight: '#F4F6FB',
} as const;

export function getMetaThemeColor(effective: EffectiveTheme): string {
  return effective === 'dark' ? CHURCH_LOGO_PALETTE.navyDeep : CHURCH_LOGO_PALETTE.navy;
}

export function parseThemePreference(raw: string | null | undefined): ThemePreference {
  if (raw === 'dark' || raw === 'light' || raw === 'system') {
    return raw;
  }
  return 'light';
}

export function resolveEffectiveTheme(
  preference: ThemePreference,
  systemPrefersDark = false
): EffectiveTheme {
  if (preference === 'dark') return 'dark';
  if (preference === 'light') return 'light';
  return systemPrefersDark ? 'dark' : 'light';
}

export function toggleDarkLightPreference(
  currentPreference: ThemePreference,
  systemPrefersDark = false
): 'light' | 'dark' {
  const currentEffective = resolveEffectiveTheme(currentPreference, systemPrefersDark);
  return currentEffective === 'dark' ? 'light' : 'dark';
}

export function loadThemePreference(): ThemePreference {
  if (typeof window === 'undefined') return 'light';
  try {
    return parseThemePreference(window.localStorage.getItem(THEME_STORAGE_KEY));
  } catch {
    return 'light';
  }
}

export function saveThemePreference(preference: ThemePreference): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, preference);
  } catch {
    // Ignore storage quota errors
  }
}

export function getSystemPrefersDark(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  try {
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  } catch {
    return false;
  }
}

export function applyThemeToDocument(preference: ThemePreference): EffectiveTheme {
  const effective = resolveEffectiveTheme(preference, getSystemPrefersDark());
  if (typeof document !== 'undefined') {
    const root = document.documentElement;
    if (effective === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    root.dataset.theme = effective;
    root.style.colorScheme = effective;

    const themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta) {
      themeMeta.setAttribute('content', getMetaThemeColor(effective));
    }
  }
  return effective;
}

export function initThemePreference(): {
  preference: ThemePreference;
  effective: EffectiveTheme;
} {
  const preference = loadThemePreference();
  const effective = applyThemeToDocument(preference);
  return { preference, effective };
}
