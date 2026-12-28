import { useEffect } from 'react';
import { DEFAULT_PALETTE } from '@appubot/theme';
import { applyPalette, takeOldBackground, takeOldLabibTheme } from './appearance';
import { native } from './native';
import { rememberScheme, savedScheme } from './scheme';
import { macSettingsOf, setState, useStore } from './store';
import { updateMacSettings } from './thisMac';

/** The colour scheme is this app's own: this Mac's setting, also with an AppuBot computer on screen (lib/thisMac.ts). */
export function useIsDark(): boolean {
  const pref = useStore((s) => macSettingsOf(s)?.theme ?? savedScheme());
  const nativeDark = useStore((s) => s.nativeDark);
  return pref === 'dark' || (pref === 'system' && nativeDark);
}

/**
 * Keeps `.dark` on <html> in sync with settings.theme + the OS appearance, and tells main about the choice; paints
 * this computer's theme (settings.palette, also what a bot just picked or designed) once its settings are known. LABIB:
 * until then the last choice stands (light for someone who never chose), so no other colour shows first.
 */
export function useThemeSync(): void {
  const pref = useStore((s) => macSettingsOf(s)?.theme);
  const dark = useIsDark();

  useEffect(() => {
    const api = native();
    let alive = true;
    void api.getNativeTheme().then((d) => { if (alive) setState({ nativeDark: d }); }).catch(() => undefined);
    const off = api.onNativeTheme((d) => setState({ nativeDark: d }));
    return () => { alive = false; off(); };
  }, []);

  useEffect(() => {
    if (!pref) return; // LABIB: not known yet: main has already read it itself
    rememberScheme(pref);
    void native().setTheme(pref).catch(() => undefined);
  }, [pref]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
  }, [dark]);

  const loaded = useStore((s) => !!macSettingsOf(s));
  const palette = useStore((s) => macSettingsOf(s)?.palette);
  const custom = useStore((s) => macSettingsOf(s)?.customThemes);
  useEffect(() => {
    if (loaded) applyPalette(palette, custom ?? []);
  }, [loaded, palette, custom]);

  // the Background picked before themes becomes its theme, once
  useEffect(() => {
    if (!loaded) return;
    const labib = takeOldLabibTheme(); // LABIB: the Labib theme is gone (2026-12-28): Mono takes its place
    const old = takeOldBackground();
    if (labib && palette) void updateMacSettings({ palette: DEFAULT_PALETTE }).catch(() => undefined);
    else if (old && !palette) void updateMacSettings({ palette: old }).catch(() => undefined);
  }, [loaded]); // eslint-disable-line react-hooks/exhaustive-deps

  // glass needs the native vibrancy that only the macOS Electron window has; data-platform places the window chrome
  useEffect(() => {
    document.documentElement.dataset.platform = import.meta.env.VITE_APPUBOT_WEB === '1' ? 'web' : native().platform;
    const glass = !!(window as Partial<Window>).appubot && native().platform === 'darwin' && import.meta.env.VITE_APPUBOT_WEB !== '1';
    document.documentElement.dataset.glass = glass ? 'on' : 'off';
  }, []);
}
