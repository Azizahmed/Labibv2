import { pathToFileURL } from 'node:url';
import { build } from '../build';
import { loadConfig } from '../config';
import { adminPage } from '../panel/service';
import type { Services } from '../services';
import { errMessage } from '../util';

/**
 * Enrol an operator's authenticator for the panel: `pnpm --filter @labib/server panel-enrol <email> [--replace]`, run
 * where the server runs, with its environment. Like the refund, there is no HTTP route on purpose: only someone with the
 * server's own settings can make a second sign-in step. The secret is printed once; add it to an authenticator app
 * (type it, or make a QR code of the otpauth:// line on your own machine) and clear the terminal.
 */
export async function panelEnrolCommand(s: Services, args: string[]): Promise<string> {
  const replace = args.includes('--replace');
  const [email, ...rest] = args.filter((a) => a !== '--replace');
  if (!email || rest.length) throw new Error('usage: panel-enrol <operator email> [--replace]');
  const r = await s.panel.enrol(email, { replace });
  const at = (lang: 'ar' | 'en') => adminPage(s.ctx.config.webUrl, lang);
  return `Authenticator for ${email.trim().toLowerCase()} (shown once):\n  secret: ${r.secret}\n  ${r.uri}\nAdd it to an authenticator app, then sign in at ${at('en')} (Arabic: ${at('ar')}).`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const config = loadConfig();
  const b = await build(config);
  try {
    console.log(await panelEnrolCommand(b.services, process.argv.slice(2)));
  } catch (e) {
    console.error(errMessage(e));
    process.exitCode = 1;
  } finally { await b.close(); }
}
