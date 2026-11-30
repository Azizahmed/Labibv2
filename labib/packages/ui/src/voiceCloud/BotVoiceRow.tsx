/**
 * The Voice row in a bot's Details (apps/desktop's BotPanel.tsx): the bot's own voice, picked from this computer's
 * reading model's voices and each cloud provider's (their lists through `voice.cloud.voices`), or "As in Settings".
 * Drawn inside the panel's own row (`Row`) with the app's `Select`; saved through `bots.update { voice }` by `onSave`.
 */
import { useEffect, useRef, useState, type ComponentType, type ReactNode } from 'react';
import { t } from '@appubot/chat-core';
import type { Bot, Settings } from '@appubot/protocol';
import { useLang } from '../lang';
import { KIND_HINTS, botVoiceFromValue, botVoiceGroups, botVoiceValue, cloudOf, type CloudVoiceInfo } from './model';

/* eslint-disable @typescript-eslint/no-explicit-any -- the app's own components, whose prop types live there */
export interface BotVoiceKit {
  Row: ComponentType<{ label: string; children: ReactNode }>;
  Select: ComponentType<any>;
}
/* eslint-enable @typescript-eslint/no-explicit-any */

export interface BotVoiceBridge {
  /** a provider's voices, quietly (undefined when it can't list them now) */
  voices(id: string): Promise<CloudVoiceInfo[] | undefined>;
}

export function BotVoiceRow({ kit, bridge, bot, voice, onSave, initialLists }: {
  kit: BotVoiceKit; bridge: BotVoiceBridge; bot: Bot; voice: Settings['voice'] | undefined;
  /** the bot's own voice, or null to take it off ("As in Settings") */
  onSave: (voice: NonNullable<Bot['voice']> | null) => void;
  /** tests and the preview: the providers' lists already loaded */
  initialLists?: Record<string, CloudVoiceInfo[]>;
}) {
  useLang();
  const [lists, setLists] = useState<Record<string, CloudVoiceInfo[] | undefined>>(initialLists ?? {});
  const providers = cloudOf(voice).providers;
  // only providers that can list voices and have a key; the others offer the voice they were set up with
  const listed = providers.filter((p) => p.hasKey && KIND_HINTS[p.kind].lists).map((p) => p.id).join(' ');
  // each provider's list is asked for once while the row is on screen
  const asked = useRef(new Set<string>(Object.keys(initialLists ?? {})));
  // (no "still mounted" flag: an answer is never asked for twice, so it must never be dropped)
  useEffect(() => {
    for (const id of listed ? listed.split(' ') : []) {
      if (asked.current.has(id)) continue;
      asked.current.add(id);
      void bridge.voices(id).then((v) => setLists((l) => ({ ...l, [id]: v ?? [] })));
    }
  }, [listed, bridge]);
  if (!voice) return null;
  const groups = botVoiceGroups({ voice, bot: bot.voice, lists, tr: (k, p) => t(k, p) });
  if (!groups.length) return null;
  const label = t('labib.voiceCloud.bot.row');
  return (
    <kit.Row label={label}>
      <kit.Select fit aria-label={label} className="min-w-0 max-w-56" value={botVoiceValue(bot.voice)}
        onChange={(e: { target: { value: string } }) => onSave(botVoiceFromValue(e.target.value))}>
        <option value="">{t('labib.voiceCloud.bot.default')}</option>
        {groups.map((g, i) => (
          <optgroup key={`${i}-${g.label}`} label={g.label || '—'}>
            {g.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </optgroup>
        ))}
      </kit.Select>
    </kit.Row>
  );
}
