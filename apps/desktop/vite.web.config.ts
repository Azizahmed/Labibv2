// The web build of the desktop window (appu.bot/app): the same renderer as electron.vite.config.ts's, served by the
// backend under /app (its files under /app/web/), with the preload bridge and this Mac's gateway replaced in the
// browser (src/renderer/src/web). `pnpm dev:web` serves it at http://localhost:5199/app with /app's API and the
// backend's account pages proxied to run.labib.bot (LABIB_WEB_BACKEND for another), its cookies kept on localhost.
import { defineConfig, type Plugin, type ProxyOptions } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pureProtocol } from './scripts/pureProtocol.mjs';
import { mockPages } from './scripts/mockPages.mjs';
import { firstPaint } from '../../labib/packages/ui/src/webFront/firstPaint'; // LABIB
import { webFonts } from '../../labib/packages/brand/src/webFonts'; // LABIB: of Thmanyah, a browser gets the title face only

const BACKEND = (process.env.LABIB_WEB_BACKEND ?? process.env.APPUBOT_WEB_BACKEND ?? 'https://run.labib.bot').replace(/\/+$/, '');
const mock = process.env.VITE_APPUBOT_MOCK === '1';
/** the site beside the app */
const SITE = (process.env.LABIB_WEB_SITE ?? process.env.APPUBOT_WEB_SITE ?? 'https://labib.bot').replace(/\/+$/, '');
const toSite: ProxyOptions = { target: SITE, changeOrigin: true, secure: true };

/** the newest version in What's new: what this build tells a computer it pairs with */
function latestVersion(): string {
  const src = readFileSync(resolve('../../packages/chat-core/src/releases.ts'), 'utf8');
  return /version:\s*'([\d.]+)'/.exec(src)?.[1] ?? '0.0.0';
}

/** LABIB: /app and the app's own paths, both sign-in returns too, load the page (web.html); the rest of /app goes to the backend */
const APP_PAGE = /^\/app\/?((imessage|apps)\/signed-in)?(\?.*)?$/;
const pageAtApp = (): Plugin => ({
  name: 'appubot-web-page',
  configureServer(server) {
    server.middlewares.use((req, _res, next) => {
      if (req.url && APP_PAGE.test(req.url)) req.url = `/app/web.html${req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : ''}`;
      next();
    });
  },
});

/** LABIB: the page before its script (labib/packages/ui/src/webFront): Labib's face over an empty card, not a blank window */
const PACKAGES = resolve('../../labib/packages');
const firstPainted = (): Plugin => ({ name: 'labib-first-paint', transformIndexHtml: (html) => html.replace('<!--first-paint-->', () => firstPaint(`${PACKAGES}/brand`, `${PACKAGES}/ui`)) });

/** the dev server talks to the backend as its own host: Origin rewritten, cookies kept on localhost (Path /app) */
const toBackend: ProxyOptions = {
  target: BACKEND,
  changeOrigin: true,
  ws: true,
  secure: true,
  cookieDomainRewrite: '',
  configure: (proxy) => {
    proxy.on('proxyReq', (req) => { if (req.getHeader('origin')) req.setHeader('origin', BACKEND); });
    proxy.on('proxyReqWs', (req) => { req.setHeader('origin', BACKEND); });
    proxy.on('proxyRes', (res) => {
      const set = res.headers['set-cookie'];
      if (set) res.headers['set-cookie'] = set.map((c) => c.replace(/;\s*Secure/gi, '').replace(/;\s*SameSite=None/gi, '; SameSite=Lax'));
      const loc = res.headers.location;
      if (typeof loc === 'string' && loc.startsWith(BACKEND)) res.headers.location = loc.slice(BACKEND.length) || '/';
    });
  },
};

export default defineConfig({
  root: resolve('src/renderer'),
  base: '/app/',
  plugins: [pageAtApp(), firstPainted(), webFonts(`${PACKAGES}/brand`) /* LABIB */, react(), tailwindcss(), pureProtocol(), mockPages(mock)],
  resolve: { alias: { '@': resolve('src/renderer/src') } },
  define: {
    'import.meta.env.VITE_APPUBOT_WEB': JSON.stringify('1'),
    'import.meta.env.VITE_APPUBOT_VERSION': JSON.stringify(process.env.APPUBOT_WEB_VERSION ?? latestVersion()),
  },
  server: {
    port: Number(process.env.APPUBOT_WEB_PORT ?? 5199),
    strictPort: true,
    proxy: mock ? { '/directory': toSite, '/bots': toSite, '/skills': toSite } : {
      '/directory': toSite,
      '/bots': toSite,
      '/skills': toSite,
      '/app/v1': toBackend,
      // LABIB: signing in and the account are the backend's own pages, on the same host
      '/sign-in': toBackend,
      '/sign-up': toBackend,
      '/account': toBackend,
      '/auth': toBackend,
      '/forgot-password': toBackend,
      '/reset-password': toBackend,
      '/portal': toBackend,
      '/app/favicon.svg': toBackend,
      '/app/fonts': toBackend,
      '/__/': toBackend,
    },
  },
  build: {
    outDir: resolve('out/web'),
    emptyOutDir: true,
    assetsDir: 'web/assets',
    sourcemap: false,
    minify: true,
    rollupOptions: { input: { web: resolve('src/renderer/web.html') } },
  },
});
