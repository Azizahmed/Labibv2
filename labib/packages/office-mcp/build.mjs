// The Office manager's MCP server, bundled to one file the agent launches (like packages/mcp-bridge/build.mjs).
import { build } from 'esbuild';

await build({
  entryPoints: ['src/main.ts'], bundle: true, platform: 'node', format: 'esm', target: 'node22', outfile: 'dist/office-mcp.mjs',
  minify: true,
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
  logLevel: 'info',
});
