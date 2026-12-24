/**
 * `import.meta.glob` and `import.meta.env`, as the bundler (Vite) gives them, for this package's own type-check. The app's type-check has Vite's own
 * declaration (`vite/client`) and never reads this file, so the two do not meet.
 */
interface ImportMeta {
  /** '1' in the web version's build (apps/desktop/vite.web.config.ts) */
  readonly env: { readonly VITE_APPUBOT_WEB?: string };
  glob<T = unknown>(pattern: string, options: { query: string; import: string; eager: true }): Record<string, T>;
}

declare module '*.css';
