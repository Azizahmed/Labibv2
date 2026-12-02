/**
 * `import.meta.glob`, as the bundler (Vite) gives it, for this package's own type-check. The app's type-check has Vite's own
 * declaration (`vite/client`) and never reads this file, so the two do not meet.
 */
interface ImportMeta {
  glob<T = unknown>(pattern: string, options: { query: string; import: string; eager: true }): Record<string, T>;
}

/** a picture imported for its URL, as the bundler (Vite) gives it; the app's type-check reads `vite/client`'s instead */
declare module '*.png' {
  const url: string;
  export default url;
}
