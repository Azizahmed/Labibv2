// LABIB: a bot's card (a `component` part, `show_component`) in the chat, drawn by Labib's `ComponentCard`
// (labib/packages/ui/src/genui) with this window's gateway, browser and markdown.
import { useCallback } from 'react';
import type { Part } from '@appubot/protocol';
import type { ComponentPart, UiEvent } from '@labib/genui';
import { ComponentCard } from '@labib/ui/genui';
import { rpc } from '../../lib/gateway';
import { native } from '../../lib/native';
import { ChatMarkdown } from './Markdown';

type CardPartType = Extract<Part, { type: 'component' }>;

export function CardPart({ part, threadId, messageId }: { part: CardPartType; threadId: string; messageId: string }) {
  const onEvent = useCallback((event: UiEvent) => rpc('chat.ui', { threadId, messageId, componentId: part.id, event: event as Record<string, unknown> }), [threadId, messageId, part.id]);
  const onOpenUrl = useCallback((url: string) => { if (/^https?:\/\//i.test(url)) void native().openExternal(url); }, []);
  const markdown = useCallback((text: string) => <ChatMarkdown text={text} />, []);
  return (
    <div className="my-1.5 flex w-full justify-center">
      <ComponentCard part={part as unknown as ComponentPart} onEvent={onEvent} onOpenUrl={onOpenUrl} markdown={markdown} />
    </div>
  );
}
