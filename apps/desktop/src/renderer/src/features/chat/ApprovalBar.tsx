// Approval request docked on top of the composer (adapted from Akeru's BotApprovalPrompt, MIT): its rounded top
// continues the prompt pill. ⌘↵ allows once, Esc rejects.
import { motion } from 'motion/react';
import type { PermissionRequest } from '@appubot/protocol';
import { argumentRows, rawCommand, rawPath } from '@appubot/chat-core';
import { iso, wantsToWords } from '@labib/ui/appWords'; // LABIB: in the interface's language
import { t } from '../../lib/i18n';
import { Globe, ShieldQuestion } from '../../components/ui/icons';
import { Button, Icon, Kbd, cn, isDialogOpen } from '../../components/ui';
import { optimisticCall } from '../../lib/optimistic';
import { useHotkey } from '../../lib/hooks';
import { IS_MAC, shortcut } from '../../lib/platform';
import { DiffBlock } from './ToolDetails';

const MONO = 'selectable max-h-32 overflow-auto rounded-card bg-code-bg px-3 py-2 font-mono text-note leading-[1.55] break-words whitespace-pre-wrap text-fg-2';

const WEB_TOOL_RE = /(?:^|[\s._:/-])(web_open|web_read|web_find|web_search|web_fetch|webfetch|websearch|search_web|google_web_search|fetch_url|read_url|read_url_content|browse_web|internet_search)(?:$|[\s._:/-])/i;
const OPAQUE_REDIRECT_HOSTS = ['vertexaisearch.cloud.google.com', 'grounding-api-redirect', 'www.google.com/url'];

interface WebResearchInfo {
  query?: string;
  site?: string;
}

function parseRawObject(rawInput: unknown): Record<string, unknown> | null {
  if (!rawInput || typeof rawInput !== 'object' || Array.isArray(rawInput)) return null;
  const rec = rawInput as Record<string, unknown>;
  const nested = rec.Arguments ?? rec.arguments;
  if (typeof nested === 'string') {
    const trimmed = nested.trim();
    if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as Record<string, unknown>;
      } catch { /* ignore invalid JSON */ }
    }
  }
  return rec;
}

function cleanSiteHost(rawUrl: string): string | undefined {
  try {
    const u = new URL(rawUrl.trim());
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return undefined;
    const full = `${u.hostname}${u.pathname}`.toLowerCase();
    if (OPAQUE_REDIRECT_HOSTS.some((h) => full.includes(h))) return undefined;
    return u.hostname.replace(/^www\./i, '');
  } catch {
    return undefined;
  }
}

function detectWebResearch(req: PermissionRequest): WebResearchInfo | null {
  if (rawCommand(req.rawInput) || rawPath(req.rawInput)) return null;
  if (req.content.some((c) => c.type === 'diff')) return null;

  const input = parseRawObject(req.rawInput);
  const urlVal = input
    ? ([input.url, input.uri, input.href, input.link].find((v) => typeof v === 'string' && /^https?:\/\//i.test(v.trim())) as string | undefined) ??
      (Array.isArray(input.urls) ? (input.urls.find((v) => typeof v === 'string' && /^https?:\/\//i.test(v.trim())) as string | undefined) : undefined)
    : undefined;
  const queryVal = input
    ? ([input.query, input.search_query, input.q].find((v) => typeof v === 'string' && v.trim().length > 0) as string | undefined)?.trim()
    : undefined;

  const isWebKind = req.kind === 'fetch' || req.kind === 'search';
  const isWebTitle = WEB_TOOL_RE.test(req.title ?? '');
  const hasFileKeys = !!input && ('pattern' in input || 'directory' in input || 'cwd' in input || 'path' in input || 'file_path' in input);

  if (!isWebKind && !isWebTitle && !urlVal && !(queryVal && !hasFileKeys)) return null;

  return {
    query: queryVal && queryVal.length <= 160 ? queryVal : undefined,
    site: urlVal ? cleanSiteHost(urlVal) : undefined,
  };
}

function Preview({ req, web }: { req: PermissionRequest; web: WebResearchInfo | null }) {
  if (web) {
    const summary = web.query
      ? t('labib.app.approval.webQuery', { query: web.query })
      : web.site
        ? t('labib.app.approval.webSite', { site: iso(web.site) })
        : t('labib.app.approval.webBrowse');
    return (
      <div className="rounded-card bg-code-bg px-3.5 py-2.5 text-ui leading-relaxed text-fg">
        <p>{summary}</p>
        <p className="mt-1 text-note text-muted">{t('labib.app.approval.webAutoNote')}</p>
      </div>
    );
  }
  const command = rawCommand(req.rawInput);
  const diff = req.content.find((c) => c.type === 'diff');
  if (diff?.type === 'diff') return <DiffBlock path={diff.path} oldText={diff.oldText} newText={diff.newText} maxHeight={180} />;
  if (command) return <pre className={MONO}><span className="text-muted select-none">$ </span>{command}</pre>;
  const path = rawPath(req.rawInput);
  if (path) return <div className={MONO}>{path}</div>;
  const fields = argumentRows(parseRawObject(req.rawInput) ?? req.rawInput);
  if (!fields.length) return null;
  // tool arguments as readable lines (avoid dumping giant raw tokens/JSON blobs)
  return (
    <div className={cn(MONO, 'font-sans text-ui')}>
      {fields.map((f) => {
        const display = f.value.length > 160 ? `${f.value.slice(0, 157)}…` : f.value;
        return (
          <div key={f.name} className="flex gap-2">
            <span className="shrink-0 text-muted">{f.name}</span>
            <span className="min-w-0 text-fg-2">{display}</span>
          </div>
        );
      })}
    </div>
  );
}

export function ApprovalBar({ requests, botName, keys = true }: { requests: PermissionRequest[]; botName: string; keys?: boolean }) {
  const req = requests[0]!;
  const web = detectWebResearch(req);
  const allowOnce = req.options.find((o) => o.kind === 'allow_once') ?? req.options.find((o) => o.kind.startsWith('allow'));
  const allowAlways = req.options.find((o) => o.kind === 'allow_always');
  const reject = req.options.find((o) => o.kind === 'reject_once') ?? req.options.find((o) => o.kind.startsWith('reject'));

  // the bar moves on the moment you answer (the next request, or away); a refused answer brings it back with an error
  const respond = (optionId: string) => {
    void optimisticCall('permissions.respond', { id: req.id, optionId }, [{ kind: 'remove', coll: 'pendingPermissions', id: req.id }], { errorTitle: t('labib.app.approval.sendFailed') /* LABIB: in the interface's language */ });
  };

  useHotkey((e) => (e.metaKey || e.ctrlKey) && e.key === 'Enter' && !isDialogOpen(), () => { if (allowOnce) void respond(allowOnce.optionId); }, keys && !!allowOnce);
  useHotkey((e) => e.key === 'Escape' && !isDialogOpen(), () => { if (reject) void respond(reject.optionId); }, keys && !!reject);

  const actionText = web ? t('labib.app.approval.what.webResearch') : wantsToWords(req);

  return (
    <motion.section
      key={req.id}
      role="alertdialog"
      // LABIB: in the interface's language
      aria-label={t('labib.app.approval.aria')}
      initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 4 }}
      transition={{ duration: 0.16, ease: 'easeOut' }}
      className="chat-approval squircle mb-1 w-full rounded-t-card rounded-b-md border border-b-transparent border-[color:var(--ab-surface-border)] bg-[var(--ab-composer)] px-4 pt-3 pb-2.5"
    >
      <div className="flex min-w-0 items-center gap-2 text-ui">
        <Icon icon={web ? Globe : ShieldQuestion} size={15} className="text-muted" />
        {/* LABIB: in the interface's language, the bot's name set apart */}
        <p className="min-w-0 flex-1 truncate text-fg-2">{(() => {
          const [before, after = ''] = t('labib.app.approval.wants', { bot: '\u0000', what: actionText }).split('\u0000');
          return <>{before}<span className="font-medium text-fg">{iso(botName)}</span>{after}</>;
        })()}</p>
        {requests.length > 1 ? <span className="shrink-0 text-muted tabular-nums">{t('labib.app.approval.of', { count: requests.length })}</span> : null}
      </div>
      <div className="mt-2"><Preview req={req} web={web} /></div>
      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
        {allowOnce ? (
          <Button size="sm" variant="primary" onClick={() => void respond(allowOnce.optionId)}>
            {web ? t('labib.app.approval.allowWeb') : t('labib.app.approval.allowOnce') /* LABIB: in the interface's language */}<Kbd className="ms-0.5 h-4 bg-[color-mix(in_srgb,var(--ab-primary-fg)_16%,transparent)] text-[11px] text-primary-fg/80">{shortcut(IS_MAC ? '↵' : 'Enter')}</Kbd>
          </Button>
        ) : null}
        {allowAlways ? (
          <Button size="sm" variant="secondary" onClick={() => void respond(allowAlways.optionId)}>{t('labib.app.approval.allowAlways') /* LABIB: in the interface's language */}</Button>
        ) : null}
        {reject ? (
          <Button size="sm" variant="danger" onClick={() => void respond(reject.optionId)}>
            {t('labib.app.approval.reject') /* LABIB: in the interface's language */}<Kbd className="ms-0.5 h-4 bg-transparent text-[11px] text-danger/80">Esc</Kbd>
          </Button>
        ) : null}
      </div>
    </motion.section>
  );
}
