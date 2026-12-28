// Chat markdown (adapted from Synara's ChatMarkdown, MIT): safe GFM (no raw HTML), Shiki code blocks in Rare UI's
// frame (components/rare/CodeBlock.tsx: language label, line numbers, soft wrap, copy), ```mermaid drawn as diagrams (MermaidDiagram.tsx), GitHub alerts, task lists, links through the
// OS browser, images that open the message's gallery (imageGallery.ts), and LaTeX maths through KaTeX when
// Settings › Appearance's "Render math" is on. Styles: `.chat-markdown` in index.css.
import { createContext, memo, useContext, useDeferredValue, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactElement, type ReactNode } from 'react';
import { MemoryLru, contentHash } from '../../lib/lruStore';
import ReactMarkdown, { type Components, type Options } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { AlertCircle, AlertTriangle, Check, Code, Copy, Info, Lightbulb, ShieldAlert, WrapText, type IconComponent } from '../../components/ui/icons';
import { CachedImg, Icon, cn } from '../../components/ui';
import { useAppearancePrefs } from '../../lib/appearance';
import { native } from '../../lib/native';
// LABIB: #8 (Jadawel 1171): Arabic text reads right to left
import { MENTION_HREF, firstStrongDir, getLocale, normalizeMathDelimiters, repairMarkdownTableDelimiters, streamingCodeHighlightIntervalMs } from '@appubot/chat-core';
import { MentionChip } from './MentionChip';
import { PathChip } from './MediaParts'; // LABIB: a file's path in a team's room
import { pathOfHref } from '@labib/ui/chatLook'; // LABIB
import { useSmoothStreamedText, useThrottledStreamingValue } from '../../lib/streaming';
import { cachedHighlight, highlight, resolveLang } from './highlight';
import { remarkAlerts, type AlertKind } from './remarkAlerts';
import { MermaidSvg, useMermaid } from './MermaidDiagram';
import { galleryProps, openGalleryAt } from './imageGallery';
import { t as say, useLocale } from '../../lib/i18n'; // LABIB: the code block's and alerts' words in the interface's language (labib.chat.md.*)
import { CodeFrame, CodeHeaderButton } from '../../components/rare/CodeBlock';
import { readTable, tableCsv, tableMarkdown } from './tableCopy';
import { IS_WEB } from '../../lib/platform'; // LABIB
import { webHref } from '../cloud/webRules'; // LABIB

export function CopyButton({ text, className, label = say('labib.chat.md.copy') /* LABIB: Arabic */, iconOnly }: { text: string; className?: string; label?: string; iconOnly?: boolean }) {
  const [done, setDone] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const copy = () => {
    void navigator.clipboard.writeText(text).then(() => {
      setDone(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setDone(false), 1200);
    });
  };
  return (
    <button
      type="button"
      onClick={copy}
      aria-label={done ? say('labib.chat.md.copied') : label} // LABIB: «نُسخ»
      title={done ? say('labib.chat.md.copied') : label}
      className={cn('ab-pill inline-flex items-center gap-1 rounded-md text-muted hover:text-fg', iconOnly ? 'size-6 justify-center' : 'px-1.5 py-1 text-note', className)}
    >
      <Icon icon={done ? Check : Copy} size={iconOnly ? 12 : 14} />
      {iconOnly ? null : done ? say('labib.chat.md.copied') : label /* LABIB: «نُسخ» */}
    </button>
  );
}

/** Whether the markdown around a code block is still streaming (code blocks throttle re-highlighting). */
const StreamingCtx = createContext(false);
/** Where a ```chart block may draw as a chart (a Dashboard text card): its drawing, or null to show the block as code. */
export const ChartFenceCtx = createContext<((code: string) => ReactNode) | null>(null);

interface HastNode { type: string; value?: string; tagName?: string; properties?: Record<string, unknown>; children?: HastNode[] }
const hastText = (n: HastNode | undefined): string => (!n ? '' : n.type === 'text' ? (n.value ?? '') : (n.children ?? []).map(hastText).join(''));

const RTL_LETTER_BLOCK = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]|[\u{10800}-\u{10FFF}\u{1E800}-\u{1EFFF}]/u;
const UNICODE_LETTER = /\p{L}/u;

/** Counts strong RTL vs LTR letters only (ignoring digits like ٣٠٪ and punctuation). */
function scriptCounts(text: string): { rtl: number; ltr: number } {
  let rtl = 0;
  let ltr = 0;
  for (const ch of text) {
    if (!UNICODE_LETTER.test(ch)) continue;
    if (RTL_LETTER_BLOCK.test(ch)) rtl++;
    else ltr++;
  }
  return { rtl, ltr };
}

/**
 * Decides a text's reading direction from its script counts rather than only the first character, so an Arabic sentence
 * that begins with a Latin brand/tool name ("Labib هادئ الآن…", "Codex مفعّل…") stays RTL and never scrambles.
 */
function dominantDir(text: string): 'rtl' | 'ltr' | undefined {
  const { rtl, ltr } = scriptCounts(text);
  if (rtl === 0 && ltr === 0) return firstStrongDir(text) ?? undefined;
  // Any sentence that has Arabic/RTL prose (at least as many RTL letters as Latin, or multiple Arabic words) is RTL
  if (rtl > 0 && (rtl >= ltr || rtl >= 4)) return 'rtl';
  return firstStrongDir(text) ?? (ltr > 0 ? 'ltr' : undefined);
}

/** Message-level forced RTL when the app is in Arabic and the message is an Arabic chat message. */
const MessageDirCtx = createContext<'rtl' | null>(null);

// LABIB: #8 (Jadawel 1171): Arabic text reads right to left
/**
 * A block's own reading direction: code (inline or fenced) doesn't count, and Arabic sentences opening with Latin
 * brand/product names (Labib, Codex, GitHub Copilot…) stay RTL. When the user is in Arabic mode and chatting in
 * Arabic, every non-code block stays 100% RTL so nothing jumps to the left or scrambles punctuation.
 */
const proseText = (n: HastNode | undefined): string => (!n || n.tagName === 'code' || n.tagName === 'pre' ? '' : n.type === 'text' ? (n.value ?? '') : (n.children ?? []).map(proseText).join(''));
export const blockDir = (node: HastNode | undefined, messageDir?: 'rtl' | null): 'rtl' | 'ltr' | undefined => {
  if (messageDir === 'rtl') return 'rtl';
  return dominantDir(proseText(node));
};

/** A markdown element drawn as itself with its own `dir` (the element's other props pass through). */
function directed(Tag: 'p' | 'ul' | 'ol' | 'li' | 'th' | 'td' | 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6'): never {
  const Block = ({ node, ...rest }: { node?: HastNode } & Record<string, unknown>) => {
    const messageDir = useContext(MessageDirCtx);
    return <Tag {...rest} dir={blockDir(node, messageDir)} />;
  };
  Block.displayName = `Directed(${Tag})`;
  return Block as never;
}

function ShikiCode({ code: liveCode, lang }: { code: string; lang: string | null }) {
  const streaming = useContext(StreamingCtx);
  // while streaming, re-tokenize the growing block at a cadence that stretches with its length (Synara)
  const code = useThrottledStreamingValue(liveCode, streaming, streamingCodeHighlightIntervalMs(liveCode.length));
  const [html, setHtml] = useState<string | null>(() => (lang ? (cachedHighlight(code, lang) ?? null) : null));

  useEffect(() => {
    if (!lang) { setHtml(null); return; }
    const hit = cachedHighlight(code, lang);
    if (hit) { setHtml(hit); return; }
    let alive = true;
    const gone = new AbortController();
    void highlight(code, lang, gone.signal).then((h) => { if (alive && h) setHtml(h); });
    return () => { alive = false; gone.abort(); };
  }, [code, lang]);

  if (html) return <div className="chat-markdown-shiki" dangerouslySetInnerHTML={{ __html: html }} />;
  // not highlighted (yet, or a language Shiki wasn't given): the same shape, so the gutter and wrapping still apply
  const lines = code.split('\n');
  return <pre className="shiki"><code>{lines.map((l, i) => <span key={i}><span className="line">{l}</span>{i < lines.length - 1 ? '\n' : null}</span>)}</code></pre>;
}

export function CodeView({ code, fence, label, wrapped = false, className }: { code: string; fence?: string; label?: string; wrapped?: boolean; className?: string }) {
  const [wrap, setWrap] = useState(wrapped);
  // ```mermaid draws as a diagram once the reply stops streaming; until then, or if it can't be drawn, it's code
  const streaming = useContext(StreamingCtx);
  const diagram = useMermaid(code, fence?.toLowerCase() === 'mermaid' && !streaming);
  const [source, setSource] = useState(false);
  const drawn = diagram?.ok && !source ? diagram.svg : null;
  return (
    <CodeFrame
      // LABIB: #8 (Jadawel 1171): Arabic text reads right to left
      dir="ltr"
      code={code}
      label={label || fence || 'text'}
      wrap={wrap}
      // a drawn diagram isn't lines of code
      showLineNumbers={!drawn}
      className={className}
      actions={(
        <>
          {diagram?.ok ? (
            <CodeHeaderButton pressed={source} onClick={() => setSource((s) => !s)} aria-label={say(source ? 'labib.chat.md.showDiagram' : 'labib.chat.md.showSource') /* LABIB: Arabic */}>
              <Icon icon={Code} size={14} />
            </CodeHeaderButton>
          ) : null}
          {drawn ? null : (
            <CodeHeaderButton pressed={wrap} onClick={() => setWrap((w) => !w)} aria-label={say(wrap ? 'labib.chat.md.wrapOff' : 'labib.chat.md.wrapOn') /* LABIB: Arabic */}>
              <Icon icon={WrapText} size={14} />
            </CodeHeaderButton>
          )}
        </>
      )}
      footer={diagram && !diagram.ok ? <p className="chat-markdown-codeblock__note" title={diagram.error}>{say('labib.chat.md.noDiagram') /* LABIB: Arabic */}</p> : null}
    >
      {drawn ? <MermaidSvg svg={drawn} /> : <ShikiCode code={code} lang={resolveLang(fence)} />}
    </CodeFrame>
  );
}

function CodeBlock({ node }: { node?: HastNode }) {
  const codeEl = node?.children?.find((c) => c.tagName === 'code');
  const classes = codeEl?.properties?.className;
  const cls = Array.isArray(classes) ? classes.map(String) : typeof classes === 'string' ? [classes] : [];
  const fence = cls.find((c) => c.startsWith('language-'))?.slice('language-'.length);
  const code = hastText(codeEl ?? node).replace(/\n$/, '');
  const drawChart = useContext(ChartFenceCtx);
  const chart = drawChart && fence?.toLowerCase() === 'chart' ? drawChart(code) : null;
  return chart ?? <CodeView code={code} fence={fence} className="chat-markdown-codeblock" />;
}

const ALERTS: Record<AlertKind, { label: string; icon: IconComponent }> = {
  note: { label: 'Note', icon: Info },
  tip: { label: 'Tip', icon: Lightbulb },
  important: { label: 'Important', icon: AlertCircle },
  warning: { label: 'Warning', icon: AlertTriangle },
  caution: { label: 'Caution', icon: ShieldAlert },
};

function Blockquote({ node, children, ...rest }: { node?: HastNode; children?: ReactNode } & Record<string, unknown>) {
  const kind = (rest['data-github-alert'] ?? node?.properties?.['data-github-alert'] ?? node?.properties?.dataGithubAlert) as AlertKind | undefined;
  const alert = kind ? ALERTS[kind] : undefined;
  const messageDir = useContext(MessageDirCtx);
  // LABIB: #8 (Jadawel 1171): Arabic text reads right to left
  const dir = blockDir(node, messageDir);
  if (!alert) return <blockquote dir={dir}>{children}</blockquote>;
  return (
    // LABIB: #8 (Jadawel 1171): Arabic text reads right to left
    <blockquote data-github-alert={kind} dir={dir}>
      <p className="markdown-alert-title"><Icon icon={alert.icon} size={15} />{say(`labib.chat.md.alert.${kind}`) /* LABIB: Arabic */}</p>
      {children}
    </blockquote>
  );
}

function DirectedTable({ node, children }: { node?: HastNode; children?: ReactNode }) {
  const messageDir = useContext(MessageDirCtx);
  const [copied, setCopied] = useState<'md' | 'csv' | null>(null);
  const data = useMemo(() => (node ? readTable(node) : null), [node]);
  const copyAs = (kind: 'md' | 'csv') => {
    if (!data) return;
    const text = kind === 'csv' ? tableCsv(data) : tableMarkdown(data);
    void navigator.clipboard.writeText(text).then(() => {
      setCopied(kind);
      setTimeout(() => setCopied((c) => (c === kind ? null : c)), 1400);
    }).catch(() => undefined);
  };
  return (
    <div className="chat-markdown-table group/table relative">
      {data ? (
        <div className="pointer-events-none absolute end-2 top-1.5 z-10 flex items-center gap-1 opacity-0 transition-opacity duration-150 group-hover/table:pointer-events-auto group-hover/table:opacity-100 focus-within:pointer-events-auto focus-within:opacity-100">
          <button type="button" onClick={() => copyAs('md')} className="ab-pill rounded-md border border-border bg-popover/90 px-1.5 py-0.5 text-note text-muted shadow-sm backdrop-blur hover:text-fg">
            {copied === 'md' ? '✓ MD' : 'Markdown'}
          </button>
          <button type="button" onClick={() => copyAs('csv')} className="ab-pill rounded-md border border-border bg-popover/90 px-1.5 py-0.5 text-note text-muted shadow-sm backdrop-blur hover:text-fg">
            {copied === 'csv' ? '✓ CSV' : 'CSV'}
          </button>
        </div>
      ) : null}
      <table dir={blockDir(node, messageDir)}>{children}</table>
    </div>
  );
}

const components: Components = {
  // a group message's @Name (chat-core linkMentions): the bot's chip
  a: ({ href, children }) => (href?.startsWith(MENTION_HREF) ? <MentionChip id={href.slice(MENTION_HREF.length)} fallback={children} /> : pathOfHref(href) ? <PathChip path={pathOfHref(href)!} /> /* LABIB: a file's path in a team's room, as its name (@labib/ui/chatLook `linkPaths`) */ : (
    <a
      href={IS_WEB ? webHref(href) : href} // LABIB: the web version shares its origin with the account pages (webRules.ts)
      title={href}
      onClick={(e) => { e.preventDefault(); if (href && /^(https?:|mailto:)/.test(href)) void native().openExternal(href); }}
    >
      {children}
    </a>
  )),
  pre: ({ node }) => <CodeBlock node={node as HastNode | undefined} />,
  blockquote: ({ node, children, ...rest }) => <Blockquote node={node as HastNode | undefined} {...rest}>{children}</Blockquote>,
  // LABIB: #8 (Jadawel 1171): Arabic text reads right to left
  table: ({ node, children }) => <DirectedTable node={node as HastNode | undefined}>{children}</DirectedTable>,
  // every block reads in its own text's direction (an Arabic paragraph with a Latin word in it stays Arabic, right
  // aligned; an English one beside it stays left to right), whatever language the app is in
  p: directed('p'), ul: directed('ul'), ol: directed('ol'), li: directed('li'), th: directed('th'), td: directed('td'),
  h1: directed('h1'), h2: directed('h2'), h3: directed('h3'), h4: directed('h4'), h5: directed('h5'), h6: directed('h6'),
  input: ({ type, checked }) => (type === 'checkbox' ? <input type="checkbox" checked={!!checked} readOnly disabled className="chat-markdown-task-checkbox" /> : null),
  // opens the message's image gallery (one inside a link opens the link instead)
  img: ({ src, alt, title }) => (typeof src === 'string' && /^(https?:|data:image\/)/.test(src)
    ? <CachedImg src={src} alt={alt ?? ''} title={title} {...galleryProps(src, alt || title)} onClick={openGalleryAt} />
    : null),
};

const remarkPlugins = [remarkGfm, remarkAlerts];
// $x^2$, $$…$$, \(…\) and \[…\] typeset as maths, made $$ first by chat-core `normalizeMathDelimiters` (a lone $ is a
// price, never maths); KaTeX's own errors show in place rather than throwing.
// KaTeX (~250 KB, plus its CSS) is a chunk of its own: loaded in a quiet moment after launch, or at once when a text
// with maths shows up before that. Only a text with `$$` in it can hold maths (remark-math reads nothing else here),
// so every other text goes through the plain plugins, which also parse quicker.
interface MathPlugins { remark: Options['remarkPlugins']; rehype: Options['rehypePlugins'] }
let mathPlugins: MathPlugins | null = null;
let mathLoading: Promise<void> | null = null;
const mathListeners = new Set<() => void>();
export function loadMath(): Promise<void> {
  mathLoading ??= Promise.all([import('remark-math'), import('rehype-katex'), import('katex/dist/katex.min.css')])
    .then(([remarkMath, rehypeKatex]) => {
      mathPlugins = {
        remark: [remarkGfm, [remarkMath.default, { singleDollarTextMath: false }], remarkAlerts],
        rehype: [[rehypeKatex.default, { throwOnError: false, strict: false }]],
      };
      for (const l of mathListeners) l();
    })
    .catch(() => { mathLoading = null; });
  return mathLoading;
}
const hasMath = (text: string) => text.includes('$$');
/** Whether KaTeX is here; a component reading it draws again when it comes. */
function useMathLoaded(wanted: boolean): boolean {
  const loaded = useSyncExternalStore((cb) => { mathListeners.add(cb); return () => { mathListeners.delete(cb); }; }, () => !!mathPlugins);
  useEffect(() => { if (wanted && !loaded) void loadMath(); }, [wanted, loaded]);
  return loaded;
}

export type MarkdownVariant = 'assistant' | 'user' | 'muted';

/**
 * Finished messages' markdown, parsed once a run: the element tree react-markdown makes (remark, rehype, KaTeX) for a
 * text, by its content hash and whether maths is on, so a chat opened again (or a message scrolled back into the
 * list) skips the parse; its code blocks find their highlighting in highlight.ts's cache and paint highlighted in the
 * first frame, and Mermaid diagrams in MermaidDiagram's. Streaming text is never kept (it changes every frame).
 */
const TREES_MAX = 600;
const trees = new MemoryLru<ReactElement>(TREES_MAX);

/**
 * The tree for a finished text: parsed now on a miss, the kept one on a hit. With maths on, a text holding some is
 * typeset once KaTeX is here; until then it reads as written and isn't kept (it is parsed again once KaTeX comes).
 */
/** Strips fenced and inline code before testing whether a message contains Arabic chat prose. */
const stripCode = (text: string): string => text.replace(/```[\s\S]*?```/g, ' ').replace(/`[^`\n]*`/g, ' ');

/** In Arabic UI mode, any message containing Arabic prose locks every non-code block to 100% RTL. */
function messageDirFor(text: string, locale: string): 'rtl' | null {
  if (locale !== 'ar') return null;
  const prose = stripCode(text);
  return scriptCounts(prose).rtl > 0 ? 'rtl' : null;
}

export function markdownTree(text: string, math: boolean, locale: string = getLocale()): ReactElement {
  const typeset = math && hasMath(text);
  const messageDir = messageDirFor(text, locale);
  const key = `${messageDir ?? 'auto'}:${typeset ? 'm' : 'p'}:${contentHash(text)}`;
  const hit = trees.get(key);
  if (hit) return hit;
  const wrap = (el: ReactElement) => <MessageDirCtx.Provider value={messageDir}>{el}</MessageDirCtx.Provider>;
  if (typeset && !mathPlugins) return wrap(ReactMarkdown({ children: text, remarkPlugins, components }));
  const tree = wrap(typeset && mathPlugins
    ? ReactMarkdown({ children: text, remarkPlugins: mathPlugins.remark, rehypePlugins: mathPlugins.rehype, components })
    : ReactMarkdown({ children: text, remarkPlugins, components }));
  trees.set(key, tree);
  return tree;
}

/**
 * Chat markdown. While `streaming`, text is revealed at Synara's steady adaptive cadence (not in network clumps),
 * the markdown re-parse is deferred/coalesced by React, and code blocks re-highlight on a throttle.
 */
export const ChatMarkdown = memo(function ChatMarkdown({ text, streaming, variant = 'assistant', className }: {
  text: string; streaming?: boolean; variant?: MarkdownVariant; className?: string;
}) {
  const locale = useLocale(); // LABIB: a memo'd row draws again when the language changes (its props alone wouldn't)
  const isStreaming = !!streaming;
  const math = useAppearancePrefs().math;
  const smoothed = useSmoothStreamedText(text, isStreaming);
  // the user's own text stays byte-for-byte what they typed
  const normalized = useMemo(() => {
    const text = variant === 'user' ? smoothed : repairMarkdownTableDelimiters(smoothed);
    return math ? normalizeMathDelimiters(text) : text;
  }, [variant, smoothed, math]);
  const deferred = useDeferredValue(normalized);
  const rendered = isStreaming ? deferred : normalized;
  const typeset = math && hasMath(rendered);
  const mathLoaded = useMathLoaded(typeset);
  const messageDir = messageDirFor(rendered, locale);
  // a finished text's tree is parsed once a run (`markdownTree`)
  const tree = useMemo(() => (isStreaming ? null : markdownTree(normalized, math, locale)), [isStreaming, normalized, math, mathLoaded, locale]);
  return (
    <div dir={messageDir ?? undefined} className={cn('chat-markdown selectable', variant === 'user' && 'chat-markdown--user', variant === 'muted' && 'chat-markdown--muted', isStreaming && 'is-streaming', className)}>
      <StreamingCtx.Provider value={isStreaming}>
        {isStreaming ? (
          <MessageDirCtx.Provider value={messageDir}>
            {typeset && mathPlugins ? (
              <ReactMarkdown remarkPlugins={mathPlugins.remark} rehypePlugins={mathPlugins.rehype} components={components}>{rendered}</ReactMarkdown>
            ) : (
              <ReactMarkdown remarkPlugins={remarkPlugins} components={components}>{rendered}</ReactMarkdown>
            )}
          </MessageDirCtx.Provider>
        ) : tree}
      </StreamingCtx.Provider>
    </div>
  );
});

