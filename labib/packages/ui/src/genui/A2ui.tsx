// The declarative card (`ui`): an A2UI v1.0 layout drawn with Labib's own parts. Inputs are two-way bound to the card's
// data model: what the user types shows at once and is written to the card on the computer (so it outlasts a reload
// and shows on the phone); a Button's event goes to the bot after those writes, with its context resolved then.
import { createContext, useContext, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { asText, buttonAction, evalValue, getAt, resolvePath, setAt, templateOf, type A2uiComponent, type A2uiSurface } from '@labib/genui';
import { t } from '@appubot/chat-core';
import { dirOf, useCardEnv } from './context';
import { Segmented } from '../segmented';

interface Surface {
  byId: Map<string, A2uiComponent>;
  model: unknown;
  /** writes a value now (shown at once) and to the card soon after */
  write(path: string, value: unknown, now?: boolean): void;
  /** sends every write still waiting (before a button's event) */
  flush(): Promise<void>;
  locale: string;
}
const SurfaceContext = createContext<Surface | null>(null);
const useSurface = () => useContext(SurfaceContext)!;

const JUSTIFY: Record<string, CSSProperties['justifyContent']> = { start: 'flex-start', center: 'center', end: 'flex-end', spaceBetween: 'space-between', spaceAround: 'space-around', spaceEvenly: 'space-evenly', stretch: 'stretch' };
const ALIGN: Record<string, CSSProperties['alignItems']> = { start: 'flex-start', center: 'center', end: 'flex-end', stretch: 'stretch' };
const ICONS: Record<string, string> = {
  add: '+', check: '✓', close: '✕', search: '⌕', mail: '✉', warning: '⚠', error: '⚠', star: '★', info: 'ⓘ', help: '?', phone: '☎', call: '☎',
  favorite: '♥', home: '⌂', delete: '🗑', edit: '✎', settings: '⚙', person: '👤', accountCircle: '👤', locationOn: '⌖', send: '➤', arrowForward: '→', arrowBack: '←',
};
const WRITE_DELAY_MS = 500;

export function A2uiCard({ p }: { p: A2uiSurface }) {
  const env = useCardEnv();
  const locale = env.lang === 'ar' ? 'ar-SA-u-nu-latn' : 'en';
  // what the user changed here and the computer's copy doesn't hold yet, by pointer
  const [local, setLocal] = useState<Record<string, unknown>>({});
  const pending = useRef(new Map<string, { value: unknown; timer: ReturnType<typeof setTimeout> | null }>());
  const sending = useRef<Promise<unknown>>(Promise.resolve());
  const model = useMemo(() => Object.entries(local).reduce<unknown>((m, [path, v]) => setAt(m, path, v), p.dataModel), [p.dataModel, local]);
  // the computer's copy caught up: drop what it now holds
  useEffect(() => {
    setLocal((cur) => {
      const keep = Object.fromEntries(Object.entries(cur).filter(([path, v]) => pending.current.has(path) || JSON.stringify(getAt(p.dataModel, path)) !== JSON.stringify(v)));
      return Object.keys(keep).length === Object.keys(cur).length ? cur : keep;
    });
  }, [p.dataModel]);
  useEffect(() => () => { for (const w of pending.current.values()) if (w.timer) clearTimeout(w.timer); }, []);

  const surface = useMemo<Surface>(() => {
    const send = (path: string) => {
      const w = pending.current.get(path);
      if (!w) return;
      if (w.timer) clearTimeout(w.timer);
      pending.current.delete(path);
      sending.current = sending.current.then(() => env.send({ type: 'input', path, value: w.value }).catch(() => undefined));
    };
    return {
      byId: new Map(p.components.map((c) => [c.id, c])),
      model,
      locale,
      write(path, value, now) {
        setLocal((cur) => ({ ...cur, [path]: value }));
        const was = pending.current.get(path);
        if (was?.timer) clearTimeout(was.timer);
        pending.current.set(path, { value, timer: now ? null : setTimeout(() => send(path), WRITE_DELAY_MS) });
        if (now) send(path);
      },
      async flush() {
        for (const path of [...pending.current.keys()]) send(path);
        await sending.current;
      },
    };
  }, [p.components, model, locale, env]);

  return (
    <SurfaceContext.Provider value={surface}>
      <Node id="root" scope="" depth={0} />
    </SurfaceContext.Provider>
  );
}

function Node({ id, scope, depth, style }: { id: string; scope: string; depth: number; style?: CSSProperties }): ReactNode {
  const s = useSurface();
  const c = s.byId.get(id);
  // a child named but not (yet) in the list: a placeholder, as A2UI's progressive drawing has it
  if (!c) return <div className="lb-a2-missing" style={style} />;
  if (depth > 40) return null;
  const weight = typeof c.weight === 'number' && c.weight > 0 ? { flex: c.weight, minWidth: 0 } : undefined;
  return <Component c={c} scope={scope} depth={depth} style={{ ...style, ...weight }} />;
}

function Children({ c, scope, depth }: { c: A2uiComponent; scope: string; depth: number }) {
  const s = useSurface();
  const tpl = templateOf(c);
  if (tpl) {
    const base = resolvePath(tpl.path, scope);
    const items = getAt(s.model, base);
    if (!Array.isArray(items)) return null;
    return <>{items.slice(0, 200).map((_, i) => <Node key={i} id={tpl.componentId} scope={`${base}/${i}`} depth={depth + 1} />)}</>;
  }
  const ids = Array.isArray(c.children) ? (c.children as unknown[]).filter((x): x is string => typeof x === 'string') : [];
  return <>{ids.map((k) => <Node key={k} id={k} scope={scope} depth={depth + 1} />)}</>;
}

/** where a bound value lives, to write the user's input back to */
function boundPath(v: unknown, scope: string): string | undefined {
  return v && typeof v === 'object' && typeof (v as Record<string, unknown>)['@path'] === 'string' ? resolvePath((v as Record<string, string>)['@path']!, scope) : undefined;
}

function Component({ c, scope, depth, style }: { c: A2uiComponent; scope: string; depth: number; style?: CSSProperties }): ReactNode {
  const s = useSurface();
  const env = useCardEnv();
  const val = (k: string) => evalValue(c[k], s.model, scope, s.locale);
  const str = (k: string) => asText(val(k));
  const [tab, setTab] = useState(0);
  const [open, setOpen] = useState(false);
  switch (c.component) {
    case 'Text': {
      const text = str('text');
      return <div className="lb-a2-text" data-variant={str('variant') || 'body'} style={style} dir={dirOf(text)}>{env.markdown(text)}</div>;
    }
    case 'Image': {
      const url = str('url');
      if (!url || !/^data:image\//.test(url)) return null;
      return <img className="lb-a2-img" src={url} alt={str('description')} data-variant={str('variant') || 'mediumFeature'} style={{ objectFit: (str('fit') === 'scaleDown' ? 'scale-down' : str('fit') || 'cover') as CSSProperties['objectFit'], ...style }} />;
    }
    case 'Icon': {
      const name = str('name');
      return <span className="lb-a2-icon" style={style} aria-hidden="true">{ICONS[name] ?? '•'}</span>;
    }
    case 'Video': case 'AudioPlayer': {
      const url = str('url');
      return /^https?:\/\//.test(url) ? <button type="button" className="lb-gu-link" style={style} onClick={() => env.openUrl(url)}>{c.component === 'Video' ? '▶' : '♪'} {str('description') || url}</button> : null;
    }
    case 'Row': case 'Column': {
      const isRow = c.component === 'Row';
      return (
        <div className={isRow ? 'lb-a2-row' : 'lb-a2-col'} style={{ justifyContent: JUSTIFY[str('justify')] ?? 'flex-start', alignItems: ALIGN[str('align')] ?? 'stretch', ...style }}>
          <Children c={c} scope={scope} depth={depth} />
        </div>
      );
    }
    case 'List':
      return <div className="lb-a2-list" data-dir={str('direction') || 'vertical'} style={{ alignItems: ALIGN[str('align')] ?? 'stretch', ...style }}><Children c={c} scope={scope} depth={depth} /></div>;
    case 'Card':
      return <div className="lb-a2-card" style={style}>{typeof c.child === 'string' && <Node id={c.child} scope={scope} depth={depth + 1} />}</div>;
    case 'Divider':
      return <hr className="lb-a2-divider" data-axis={str('axis') || 'horizontal'} style={style} />;
    case 'Tabs': {
      const tabs = Array.isArray(c.tabs) ? (c.tabs as Record<string, unknown>[]) : [];
      const cur = tabs[Math.min(tab, tabs.length - 1)];
      return (
        <div style={style}>
          {/* the app's one bar (../segmented, wave 4), the open tab a filled block */}
          <Segmented kind="tabs" size="sm" className="lb-a2-tabs" label={t('labib.genui.tabs')} value={String(Math.min(tab, tabs.length - 1))} onChange={(id) => setTab(Number(id))}
            items={tabs.map((tb, i) => ({ id: String(i), label: asText(evalValue(tb.title, s.model, scope, s.locale)) }))} />
          {cur && typeof cur.child === 'string' && <Node id={cur.child} scope={scope} depth={depth + 1} />}
        </div>
      );
    }
    case 'Modal':
      // shown in place under what opens it: a chat card has no room of its own for a dialog
      return (
        <div style={style}>
          <div role="button" tabIndex={0} onClick={() => setOpen((x) => !x)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpen((x) => !x); } }} style={{ cursor: 'pointer' }}>
            {typeof c.trigger === 'string' && <Node id={c.trigger} scope={scope} depth={depth + 1} />}
          </div>
          {open && typeof c.content === 'string' && <div className="lb-a2-modal"><Node id={c.content} scope={scope} depth={depth + 1} /></div>}
        </div>
      );
    case 'Button': {
      const variant = str('variant');
      const press = async () => {
        const a = buttonAction(c.action, s.model, scope, s.locale);
        if (a.kind === 'openUrl') { env.openUrl(a.url); return; }
        if (a.kind !== 'event') return;
        await s.flush();
        const child = typeof c.child === 'string' ? s.byId.get(c.child) : undefined;
        const label = child?.component === 'Text' ? asText(evalValue(child.text, s.model, scope, s.locale)).replace(/[#*_`]/g, '').trim() : '';
        await env.send({ type: 'action', action: a.name, context: a.context, source: c.id, ...(label ? { label: label.slice(0, 120) } : {}), ...(a.userMessage ? { userMessage: a.userMessage } : {}) }).catch(() => undefined);
      };
      return (
        <button type="button" className="lb-btn" data-variant={variant === 'primary' ? 'primary' : variant === 'borderless' ? 'borderless' : undefined} disabled={env.busy} style={style} onClick={() => void press()}>
          {typeof c.child === 'string' ? <ButtonLabel id={c.child} scope={scope} /> : null}
        </button>
      );
    }
    case 'TextField': {
      const path = boundPath(c.value, scope);
      const variant = str('variant') || 'shortText';
      const value = str('value');
      const set = (v: string) => { if (path) s.write(path, variant === 'number' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : v); };
      const common = { className: 'lb-field', value, placeholder: str('placeholder'), disabled: !path, dir: dirOf(value) ?? 'auto', onChange: (e: { target: { value: string } }) => set(e.target.value), onBlur: () => void s.flush() };
      return (
        <label className="lb-a2-field" style={style}>
          {str('label') && <span className="lb-label">{str('label')}</span>}
          {variant === 'longText' ? <textarea {...common} rows={3} /> : <input {...common} type={variant === 'obscured' ? 'password' : variant === 'number' ? 'number' : 'text'} />}
        </label>
      );
    }
    case 'CheckBox': {
      const path = boundPath(c.value, scope);
      return (
        <label className="lb-a2-check" style={style}>
          <input type="checkbox" checked={!!val('value')} disabled={!path} onChange={(e) => path && s.write(path, e.target.checked, true)} />
          <span dir={dirOf(str('label'))}>{str('label')}</span>
        </label>
      );
    }
    case 'ChoicePicker': {
      const path = boundPath(c.value, scope);
      const multi = str('variant') === 'multipleSelection';
      const raw = val('value');
      const picked = Array.isArray(raw) ? raw.map(asText) : raw === undefined || raw === null || raw === '' ? [] : [asText(raw)];
      const opts = (Array.isArray(c.options) ? (c.options as Record<string, unknown>[]) : []).map((o) => ({ label: asText(evalValue(o.label, s.model, scope, s.locale)), value: asText(evalValue(o.value, s.model, scope, s.locale)) }));
      const pick = (v: string) => {
        if (!path) return;
        const next = multi ? (picked.includes(v) ? picked.filter((x) => x !== v) : [...picked, v]) : [v];
        s.write(path, next, true);
      };
      const chips = str('displayStyle') === 'chips';
      return (
        <div className="lb-a2-field" style={style} role="group" aria-label={str('label') || undefined}>
          {str('label') && <span className="lb-label">{str('label')}</span>}
          {chips ? (
            <div className="lb-a2-chips">{opts.map((o) => <button key={o.value} type="button" className="lb-a2-chip" aria-pressed={picked.includes(o.value)} disabled={!path} onClick={() => pick(o.value)}>{o.label}</button>)}</div>
          ) : (
            opts.map((o) => (
              <label key={o.value} className="lb-a2-check">
                <input type={multi ? 'checkbox' : 'radio'} name={`${c.id}${scope}`} checked={picked.includes(o.value)} disabled={!path} onChange={() => pick(o.value)} />
                <span>{o.label}</span>
              </label>
            ))
          )}
        </div>
      );
    }
    case 'Slider': {
      const path = boundPath(c.value, scope);
      const min = Number(val('min') ?? 0) || 0;
      const max = Number(val('max') ?? 100) || 100;
      const steps = Number(val('steps'));
      const v = Number(val('value') ?? min);
      return (
        <label className="lb-a2-field" style={style}>
          {str('label') && <span className="lb-label">{str('label')}</span>}
          <span className="lb-a2-slider" dir="ltr">
            <input type="range" min={min} max={max} step={steps >= 1 ? (max - min) / steps : 'any'} value={Number.isFinite(v) ? v : min} disabled={!path} onChange={(e) => path && s.write(path, Number(e.target.value))} onPointerUp={() => void s.flush()} />
            <span className="lb-gu-num" style={{ minWidth: 36, textAlign: 'end' }}>{Number.isFinite(v) ? v : ''}</span>
          </span>
        </label>
      );
    }
    case 'DateTimeInput': {
      const path = boundPath(c.value, scope);
      const date = val('enableDate') !== false && (val('enableDate') === true || val('enableTime') !== true);
      const time = val('enableTime') === true;
      const type = date && time ? 'datetime-local' : time ? 'time' : 'date';
      const raw = str('value');
      const shown = type === 'datetime-local' ? raw.slice(0, 16) : type === 'date' ? raw.slice(0, 10) : raw.slice(0, 5);
      return (
        <label className="lb-a2-field" style={style}>
          {str('label') && <span className="lb-label">{str('label')}</span>}
          <input className="lb-field" type={type} value={shown} min={str('min') || undefined} max={str('max') || undefined} disabled={!path} onChange={(e) => path && s.write(path, e.target.value, true)} />
        </label>
      );
    }
    default:
      return null;
  }
}

/** A button's words: its child Text read plainly (no paragraph round it). */
function ButtonLabel({ id, scope }: { id: string; scope: string }) {
  const s = useSurface();
  const c = s.byId.get(id);
  if (!c) return null;
  if (c.component === 'Text') return <>{asText(evalValue(c.text, s.model, scope, s.locale)).replace(/[#*_`]/g, '').trim()}</>;
  return <Node id={id} scope={scope} depth={1} />;
}
