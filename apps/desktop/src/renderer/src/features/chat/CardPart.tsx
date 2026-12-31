// LABIB: a bot's card (a `component` part, `show_component`) in the chat, drawn by Labib's `ComponentCard`
// (labib/packages/ui/src/genui) with this window's gateway, browser and markdown.
import { useCallback } from 'react';
import type { Part } from '@appubot/protocol';
import type { ComponentPart, UiEvent } from '@labib/genui';
import { ComponentCard } from '@labib/ui/genui';
import { rpc } from '../../lib/gateway';
import { native } from '../../lib/native';
import { openApp } from '../apps/madeApps';
import { ChatMarkdown } from './Markdown';

type CardPartType = Extract<Part, { type: 'component' }>;

export function CardPart({ part, threadId, messageId }: { part: CardPartType; threadId: string; messageId: string }) {
  const onEvent = useCallback((event: UiEvent) => rpc('chat.ui', { threadId, messageId, componentId: part.id, event: event as Record<string, unknown> }), [threadId, messageId, part.id]);
  // an app an agent made opens inside this window, as from Jadawel's page
  const app = part.kind === 'app' ? String((part.props as { name?: unknown } | undefined)?.name ?? '') : '';
  const onOpenUrl = useCallback((url: string) => {
    if (app) openApp({ url, name: app }, threadId);
    else if (/^https?:\/\//i.test(url)) void native().openExternal(url);
  }, [app, threadId]);
  const markdown = useCallback((text: string) => <ChatMarkdown text={text} />, []);
  return (
    <div className="my-1.5 flex w-full justify-center">
      <ComponentCard part={part as unknown as ComponentPart} onEvent={onEvent} onOpenUrl={onOpenUrl} markdown={markdown} />
    </div>
  );
}
