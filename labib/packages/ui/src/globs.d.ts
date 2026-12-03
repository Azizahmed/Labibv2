/**
 * `import.meta.glob`, as the bundler (Vite) gives it, for this package's own type-check. The app's type-check has Vite's own
 * declaration (`vite/client`) and never reads this file, so the two do not meet.
 */
interface ImportMeta {
  glob<T = unknown>(pattern: string, options: { query: string; import: string; eager: true }): Record<string, T>;
}

declare module '*.css';
