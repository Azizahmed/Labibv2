/**
 * The phone reaches a computer on the same Wi-Fi (or over Tailscale) at its own address, with plain `http://` and
 * `ws://`: what goes over them is the end-to-end encrypted channel (X25519 and AES-256-GCM, the computer's key pinned
 * from the QR), so the transport needn't be TLS, and a computer's address has no certificate to give. Android blocks
 * plain traffic in release builds unless the app says so (debug builds always allow it, which hid this).
 *
 * It says so through a network security config (plugins/networkSecurity.js), not `usesCleartextTraffic`: Labib's own
 * servers stay TLS-only, and the app keeps plain traffic to the private and local ranges (src/core/netGuard.ts).
 */
const fs = require('node:fs');
const path = require('node:path');
const { withAndroidManifest, withDangerousMod } = require('expo/config-plugins');
const { networkSecurityXml } = require('./networkSecurity');

module.exports = function withLocalNetwork(config) {
  config = withDangerousMod(config, ['android', async (c) => {
    const dir = path.join(c.modRequest.platformProjectRoot, 'app', 'src', 'main', 'res', 'xml');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'network_security_config.xml'), networkSecurityXml());
    return c;
  }]);
  return withAndroidManifest(config, (c) => {
    const app = c.modResults.manifest.application?.[0];
    if (app) {
      delete app.$['android:usesCleartextTraffic'];
      app.$['android:networkSecurityConfig'] = '@xml/network_security_config';
    }
    return c;
  });
};
