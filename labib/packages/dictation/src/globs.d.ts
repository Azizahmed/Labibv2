/** A file's address as the bundler (Vite) gives it, for this package's own type-check (the app's has `vite/client`). */
declare module '*.wasm?url' { const url: string; export default url; }
