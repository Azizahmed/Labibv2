/**
 * A card as a whole: the part made from its pieces (with its words worked out), and the part a user's event turns it
 * into. Pure, so the core's host and the app's preview (its mock gateway) do the very same thing.
 */
import { applyEvent, UiEventSchema, type EventOutcome, type UiEvent } from './ops';
import { checkProps, type ComponentPart } from './schema';
import { componentText } from './text';
import type { CardLang } from './words';

/** `lang`: the words the text version adds of its own (the card's content stays as the bot wrote it). */
export function cardPart(card: Omit<ComponentPart, 'type' | 'text'>, lang: CardLang = 'en'): ComponentPart {
  const title = card.title ?? (typeof card.props.title === 'string' ? card.props.title : undefined);
  const { title: _, ...rest } = card;
  return { type: 'component', ...rest, ...(title ? { title } : {}), text: componentText(card.kind, card.props, { status: card.status, message: card.message, title, lang }) };
}

/**
 * The card after the user's event, its revision one more, and what else follows: a note for the bot, a message to
 * send it. Throws when the event doesn't fit the card (with words fit for the user).
 */
export function cardAfterEvent(card: ComponentPart, raw: unknown, lang: CardLang = 'en'): { part: ComponentPart; event: UiEvent } & Omit<EventOutcome, 'props'> {
  const ev = UiEventSchema.safeParse(raw);
  if (!ev.success) throw new Error(`That isn't something a card takes: ${ev.error.issues[0]?.message ?? 'bad event'}`);
  if (card.status !== 'ready') throw new Error('That card is not ready yet');
  const out = applyEvent(card, ev.data);
  let props = out.props;
  if (props !== card.props) {
    const c = checkProps(card.kind, props);
    if (!c.ok) throw new Error(c.error);
    props = c.props;
  }
  const picks = out.pick ? [...(card.picks ?? []), { ...out.pick, at: Date.now() }].slice(-20) : card.picks;
  const part = cardPart({ id: card.id, kind: card.kind, status: card.status, ...(card.message ? { message: card.message } : {}), props, rev: card.rev + 1, ...(picks ? { picks } : {}) }, lang);
  return { part, event: ev.data, ...(out.note ? { note: out.note } : {}), ...(out.send ? { send: out.send } : {}), ...(out.pick ? { pick: out.pick } : {}) };
}
