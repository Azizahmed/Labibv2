import { ConnectorReasonSchema, type Connector, type ConnectorReason } from '@appubot/protocol';
import { getLocale, t, tn } from '@appubot/chat-core'; // LABIB: the summary in the interface's language
import { iso } from '@labib/ui/appWords';
import { errorWords } from '@labib/ui/serverWords';

/** Arguments as typed on one line: split at spaces, a quoted one kept whole (`--dir "My Files"`). */
export function splitArgs(text: string): string[] {
  const out: string[] = [];
  let cur = '';
  let quote: string | null = null;
  let any = false;
  for (const ch of text) {
    if (quote) { if (ch === quote) quote = null; else cur += ch; continue; }
    if (ch === '"' || ch === "'") { quote = ch; any = true; continue; }
    if (/\s/.test(ch)) { if (any || cur) out.push(cur); cur = ''; any = false; continue; }
    cur += ch;
  }
  if (any || cur) out.push(cur);
  return out;
}

/** Arguments back on one line, quoting the ones that need it. */
export function joinArgs(args: readonly string[]): string {
  return args.map((a) => (a === '' || /[\s"']/.test(a) ? (a.includes('"') ? `'${a}'` : `"${a}"`) : a)).join(' ');
}

/** LABIB (#84): why a connector can't be used, as a person reads it: the line, and what the server or its process said */
export interface ReasonWords { line: string; detail?: string }

/**
 * LABIB (#84): a reason the core gave by its code (`Connector.reason`, a refusal's `data.reason`), in the window's
 * language: its line by `labib.ft.cn.err.<code>` with its names kept whole, and what was said beside it, folded on
 * screen. A code this window doesn't know yet, or a core that sends no code, keeps the core's English (`english`), its
 * locked line said in Arabic by its words (#81).
 */
export function reasonWords(reason: ConnectorReason | undefined, english?: string, lang: string = getLocale()): ReasonWords | undefined {
  if (reason) {
    const key = `labib.ft.cn.err.${reason.code}`;
    const params = Object.fromEntries(Object.entries(reason.params ?? {}).map(([k, v]) => [k, iso(v, lang)]));
    const line = t(key, params);
    if (line !== key) return { line, ...(reason.detail ? { detail: reason.detail } : {}) };
  }
  return english ? { line: errorWords(undefined, english, lang) } : undefined;
}

/** LABIB (#84): the reason a refusal of `connectors.*` carries (`data.reason`), when it carries one */
export function refusalReason(data: unknown): ConnectorReason | undefined {
  const r = ConnectorReasonSchema.safeParse((data as { reason?: unknown } | undefined)?.reason);
  return r.success ? r.data : undefined;
}

/** LABIB (#84): a connector's own reason line (`signIn`, `error`), in the window's language */
const reasonLine = (c: Connector): string | undefined => reasonWords(c.reason, c.error)?.line;

/** A connector's line under its name: how it is doing, its tools and its bots. */
export function connectorSummary(c: Connector, botCount: number, lang: string = getLocale()): string {
  if (lang === 'ar') return connectorSummaryAr(c, botCount); // LABIB: Arabic (labib.ft.cn.*); English below as it was
  if (c.status === 'connecting') return 'Connecting…';
  if (c.status === 'signIn') return reasonLine(c) ?? 'Sign in to use it';
  if (c.status === 'error') return reasonLine(c) ?? 'Can’t be reached';
  const on = c.tools.filter((t) => t.on).length;
  const tools = on === c.tools.length ? `${on} ${on === 1 ? 'tool' : 'tools'}` : `${on} of ${c.tools.length} tools on`;
  const bots = c.bots === 'all' ? 'All bots' : c.bots.length === 0 ? 'No bots' : `${c.bots.length} of ${botCount} ${botCount === 1 ? 'bot' : 'bots'}`;
  return `Connected · ${tools} · ${bots}`;
}

/** LABIB: the summary in Arabic: «متصل · 3 أدوات · كل الوكلاء»; why it can't be used by the core's code (#84) */
function connectorSummaryAr(c: Connector, botCount: number): string {
  if (c.status === 'connecting') return t('labib.ft.cn.connecting');
  if (c.status === 'signIn') return reasonLine(c) ?? t('labib.ft.cn.signInToUse');
  if (c.status === 'error') return reasonLine(c) ?? t('labib.ft.cn.unreachable');
  const on = c.tools.filter((x) => x.on).length;
  const tools = on === c.tools.length ? tn('labib.ft.cn.tools', on) : t('labib.ft.cn.toolsOn', { on, total: c.tools.length });
  const bots = c.bots === 'all' ? t('labib.ft.cn.allBots') : c.bots.length === 0 ? t('labib.ft.cn.noBots') : tn('labib.ft.cn.someBots', c.bots.length, { total: botCount });
  return `${t('labib.ft.cn.connected')} · ${tools} · ${bots}`;
}
