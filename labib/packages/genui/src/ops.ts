/**
 * Changing a card that is already in the chat: the bot's `update_component` operations, and what the user does on
 * it (ticks, adds, presses, types). Both write the same props, so the card is one state the bot and the user share
 * (CopilotKit's "shared state"): the user sees the bot's changes as it makes them, the bot reads the user's with
 * `read_component` or hears them at its next turn.
 */
import { z } from 'zod';
import { pointerTokens, setAt } from './a2ui';

/**
 * A path into a card's props: slash-separated keys (`/title`, `/dataModel/contact/email`); in a list, a position
 * (`/items/0`), `-` for the end (to append), or `@id` for the item with that id (`/items/@milk/done`).
 */
export const OpSchema = z.discriminatedUnion('op', [
  z.object({ op: z.literal('set'), path: z.string().min(1).max(300), value: z.unknown() }),
  z.object({ op: z.literal('remove'), path: z.string().min(1).max(300) }),
  z.object({ op: z.literal('append'), path: z.string().min(1).max(300), value: z.unknown() }),
  z.object({ op: z.literal('merge'), path: z.string().min(1).max(300), value: z.record(z.string(), z.unknown()) }),
]);
export type Op = z.infer<typeof OpSchema>;

/** `@id` segments turned into positions, against the props as they are; an id that isn't there is an error. */
function concretePath(props: unknown, path: string): string {
  const out: string[] = [];
  let cur: unknown = props;
  for (const t of pointerTokens(path.startsWith('/') ? path : `/${path.replace(/\./g, '/')}`)) {
    let tok = t;
    if (Array.isArray(cur) && t.startsWith('@')) {
      const want = t.slice(1);
      const i = cur.findIndex((x) => x && typeof x === 'object' && (x as Record<string, unknown>).id === want);
      if (i < 0) throw new Error(`no item with id "${want}" at ${out.length ? '/' + out.join('/') : 'the top'}`);
      tok = String(i);
    }
    out.push(tok);
    cur = cur && typeof cur === 'object' ? (Array.isArray(cur) ? cur[Number(tok)] : (cur as Record<string, unknown>)[tok]) : undefined;
  }
  return '/' + out.map((t) => t.replace(/~/g, '~0').replace(/\//g, '~1')).join('/');
}

function readAt(props: unknown, pointer: string): unknown {
  let cur: unknown = props;
  for (const t of pointerTokens(pointer)) {
    if (cur === null || typeof cur !== 'object') return undefined;
    cur = Array.isArray(cur) ? cur[Number(t)] : (cur as Record<string, unknown>)[t];
  }
  return cur;
}

/** The props with the operations done in order (the caller checks the result against the kind's schema). */
export function applyOps(props: Record<string, unknown>, ops: readonly Op[]): Record<string, unknown> {
  let cur = structuredClone(props);
  for (const [n, op] of ops.entries()) {
    try {
      const at = concretePath(cur, op.path);
      if (at === '/') throw new Error('a path names a key of the props, not all of them (send props to replace them)');
      switch (op.op) {
        case 'set': cur = setAt(cur, at, op.value === null ? null : op.value); break;
        case 'remove': {
          const tokens = pointerTokens(at);
          const parent = readAt(cur, '/' + tokens.slice(0, -1).map((t) => t.replace(/~/g, '~0').replace(/\//g, '~1')).join('/'));
          if (parent === undefined || readAt(cur, at) === undefined) throw new Error('nothing there to remove');
          cur = setAt(cur, at, null);
          break;
        }
        case 'append': {
          const list = readAt(cur, at);
          if (list !== undefined && !Array.isArray(list)) throw new Error('append needs a list there');
          cur = setAt(cur, at, [...((list as unknown[] | undefined) ?? []), op.value]);
          break;
        }
        case 'merge': {
          const was = readAt(cur, at);
          if (was !== undefined && (was === null || typeof was !== 'object' || Array.isArray(was))) throw new Error('merge needs an object there');
          cur = setAt(cur, at, { ...((was as Record<string, unknown> | undefined) ?? {}), ...op.value });
          break;
        }
      }
    } catch (e) {
      throw new Error(`ops[${n}] (${op.op} ${op.path}): ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return cur;
}

/* ------------------------------------------------------------------ the user's side */

/** What the user did on a card (`chat.ui` from the app or the phone). */
export const UiEventSchema = z.discriminatedUnion('type', [
  /** a task ticked or unticked */
  z.object({ type: z.literal('toggle'), item: z.string().min(1).max(60), done: z.boolean() }),
  /** a task the user added */
  z.object({ type: z.literal('add'), text: z.string().trim().min(1).max(300) }),
  /** a task the user took off */
  z.object({ type: z.literal('remove'), item: z.string().min(1).max(60) }),
  /** a task's words changed */
  z.object({ type: z.literal('edit'), item: z.string().min(1).max(60), text: z.string().trim().min(1).max(300) }),
  /** a button pressed: a card's own (`action`, on `item` when it is an item's), or a declarative card's event */
  z.object({
    type: z.literal('action'),
    action: z.string().min(1).max(80),
    item: z.string().min(1).max(60).optional(),
    /** a declarative card's event: its context, resolved when pressed, and the component that sent it */
    context: z.record(z.string(), z.unknown()).optional(),
    source: z.string().max(64).optional(),
    /** what the button said (the user's message in the chat when the event names none) */
    label: z.string().max(120).optional(),
    userMessage: z.string().max(500).optional(),
  }),
  /** a declarative card's input changed: its data model at `path` */
  z.object({ type: z.literal('input'), path: z.string().min(1).max(300), value: z.unknown() }),
]);
export type UiEvent = z.infer<typeof UiEventSchema>;

type Item = Record<string, unknown> & { id: string };
const items = (props: Record<string, unknown>): Item[] => (Array.isArray(props.items) ? (props.items as Item[]) : []);
const quote = (s: unknown, max = 80) => {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim();
  return `“${t.length > max ? t.slice(0, max - 1) + '…' : t}”`;
};

/** What an event does to a card: its new props, the line the bot hears later, or a message to send it now. */
export interface EventOutcome {
  props: Record<string, unknown>;
  /** for the bot's next turn ("ticked “Buy milk”"); none for a change it needn't hear of (typing in a field) */
  note?: string;
  /** a button press: the user's message in the chat, and what the bot is told with it */
  send?: { text: string; preface: string };
  /** the pick to remember on the card */
  pick?: { action: string; item?: string };
}

/** The event applied to the card, or an error when it doesn't fit (an item that isn't there, a card you can't edit). */
export function applyEvent(card: { id: string; kind: string; title?: string; props: Record<string, unknown> }, ev: UiEvent): EventOutcome {
  const { props } = card;
  const name = card.title ? `your “${card.title}” card` : `your ${card.kind} card`;
  const editable = card.kind === 'tasks' && props.editable !== false;
  const needTasks = () => { if (!editable) throw new Error(card.kind === 'tasks' ? 'This list is read-only' : 'Only a task list takes that'); };
  const find = (id: string) => {
    const i = items(props).findIndex((x) => x.id === id);
    if (i < 0) throw new Error(`No item "${id}" on this card`);
    return i;
  };
  switch (ev.type) {
    case 'toggle': {
      needTasks();
      const i = find(ev.item);
      const list = items(props).map((x, k) => (k === i ? { ...x, done: ev.done } : x));
      return { props: { ...props, items: list }, note: `${ev.done ? 'ticked' : 'unticked'} ${quote(list[i]!.text)}` };
    }
    case 'add': {
      needTasks();
      const taken = new Set(items(props).map((x) => x.id));
      let n = items(props).length + 1;
      while (taken.has(`u${n}`)) n++;
      return { props: { ...props, items: [...items(props), { id: `u${n}`, text: ev.text, done: false }] }, note: `added ${quote(ev.text)}` };
    }
    case 'remove': {
      needTasks();
      const i = find(ev.item);
      const gone = items(props)[i]!;
      return { props: { ...props, items: items(props).filter((_, k) => k !== i) }, note: `removed ${quote(gone.text)}` };
    }
    case 'edit': {
      needTasks();
      const i = find(ev.item);
      const was = items(props)[i]!;
      return { props: { ...props, items: items(props).map((x, k) => (k === i ? { ...x, text: ev.text } : x)) }, note: `changed ${quote(was.text)} to ${quote(ev.text)}` };
    }
    case 'input': {
      if (card.kind !== 'ui') throw new Error('Only a declarative card has inputs');
      const path = ev.path.startsWith('/') ? ev.path : `/${ev.path}`;
      const dataModel = setAt((props.dataModel ?? {}) as Record<string, unknown>, path, ev.value === undefined ? null : ev.value);
      return { props: { ...props, dataModel }, note: `set ${path} to ${quote(typeof ev.value === 'string' ? ev.value : JSON.stringify(ev.value), 60)}` };
    }
    case 'action': {
      let label = ev.label?.trim();
      let on = '';
      let itemName = '';
      if (card.kind === 'screens') {
        // the card's own two buttons: this one, or the bot's pick
        if (ev.action === 'choose' && ev.item) {
          itemName = String(items(props)[find(ev.item)]!.title);
          on = ` on ${quote(itemName)} (item ${ev.item})`;
        } else if (ev.action !== 'any' || ev.item) throw new Error(`No button "${ev.action}" on this card`);
      } else if (card.kind !== 'ui') {
        // a card's own button, or one on an item: check it is there, and use its own words
        const own = Array.isArray(props.actions) ? (props.actions as { id: string; label: string }[]) : [];
        if (ev.item) {
          const it = items(props)[find(ev.item)]!;
          const acts = Array.isArray(it.actions) ? (it.actions as { id: string; label: string }[]) : [];
          const a = acts.find((x) => x.id === ev.action) ?? own.find((x) => x.id === ev.action);
          if (!a) throw new Error(`No button "${ev.action}" on that item`);
          label = a.label;
          itemName = String(it.title ?? it.text ?? it.id).replace(/\s+/g, ' ').trim().slice(0, 80);
          on = ` on ${quote(itemName)} (item ${it.id})`;
        } else {
          const a = own.find((x) => x.id === ev.action);
          if (!a) throw new Error(`No button "${ev.action}" on this card`);
          label = a.label;
        }
      }
      const said = ev.userMessage?.trim() || [label || ev.action, itemName].filter(Boolean).join(' · ');
      const context = ev.context && Object.keys(ev.context).length ? ` Its context: ${JSON.stringify(ev.context).slice(0, 2000)}.` : '';
      const model = card.kind === 'ui' && props.sendDataModel ? ` The card's data model now: ${JSON.stringify(props.dataModel ?? {}).slice(0, 4000)}.` : '';
      const preface = `[Labib: the user pressed ${label ? quote(label, 40) : 'a button'} (action "${ev.action}")${on} on ${name} (component ${card.id}).${context}${model} Act on it as their request.]`;
      return { props, send: { text: said, preface }, pick: { action: ev.action, ...(ev.item ? { item: ev.item } : {}) } };
    }
  }
}
