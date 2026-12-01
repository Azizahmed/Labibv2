import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';

const ROOT = join(__dirname, '..', '..');
const require = createRequire(import.meta.url);
const { networkSecurityXml, TLS_ONLY } = require(join(ROOT, 'plugins', 'networkSecurity.js')) as { networkSecurityXml(): string; TLS_ONLY: string[] };

describe('the Android network security config', () => {
  test('Labib’s own servers are TLS-only, and only the system’s certificates are trusted', () => {
    const xml = networkSecurityXml();
    const tlsOnly = /<domain-config cleartextTrafficPermitted="false">([\s\S]*?)<\/domain-config>/.exec(xml)?.[1] ?? '';
    for (const d of ['labib.bot', 'labib.sa', 'labib.azoz.cloud']) expect(tlsOnly).toContain(`<domain includeSubdomains="true">${d}</domain>`);
    expect(TLS_ONLY).toContain('labib.bot');
    expect(xml).toContain('<certificates src="system" />');
    expect(xml).not.toContain('src="user"');
  });

  test('the app is built with the config, not usesCleartextTraffic for every host', () => {
    const plugin = readFileSync(join(ROOT, 'plugins', 'withLocalNetwork.js'), 'utf8');
    expect(plugin).toContain(`'android:networkSecurityConfig'] = '@xml/network_security_config'`);
    expect(plugin).toContain(`delete app.$['android:usesCleartextTraffic']`);
    const config = readFileSync(join(ROOT, 'app.config.js'), 'utf8');
    expect(config).toContain(`'./plugins/withLocalNetwork'`);
    expect(config).not.toContain('usesCleartextTraffic');
  });

  test('the guard is installed before anything connects (index.js, right after the polyfills)', () => {
    const index = readFileSync(join(ROOT, 'index.js'), 'utf8');
    const order = ['./src/platform/polyfills', './src/platform/plainGuard', 'expo-router/entry'].map((m) => index.indexOf(`import '${m}'`));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });
});
