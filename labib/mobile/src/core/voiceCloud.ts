/**
 * The phone's read-only view of its computer's cloud voice (cloud voice by API): which provider hears and which speaks
 * there, by name and kind, from `settings.get`'s `voice.cloud`. Only names reach the phone: a provider's key stays in
 * the computer's Vault, and the phone never asks for one. A computer from before cloud voices has no `cloud`: its own models.
 */
import type { Settings } from '@appubot/protocol';

type Cloud = NonNullable<Settings['voice']['cloud']>;
export type CloudVoiceKind = Cloud['providers'][number]['kind'];

/** One direction on the computer: absent = its own model. */
export interface ComputerCloudUse { name: string; kind: CloudVoiceKind }
export interface ComputerCloud { hearing?: ComputerCloudUse; speaking?: ComputerCloudUse }

/** What the computer uses, by name and kind only (a provider id that no longer exists reads as its own model). */
export function computerCloud(cloud: Cloud | undefined | null): ComputerCloud {
  if (!cloud) return {};
  const of = (id: string | undefined): ComputerCloudUse | undefined => {
    const p = id ? cloud.providers.find((x) => x.id === id) : undefined;
    return p ? { name: p.name, kind: p.kind } : undefined;
  };
  const hearing = of(cloud.stt);
  const speaking = of(cloud.tts);
  return { ...(hearing ? { hearing } : {}), ...(speaking ? { speaking } : {}) };
}

type Key = 'vcloud.hearing' | 'vcloud.speaking' | 'vcloud.own' | 'vcloud.none' | 'vcloud.named' | `vcloud.kind.${CloudVoiceKind}`;
type T = (key: Key, params?: Record<string, string>) => string;

/** A provider as the line says it: its name, with its kind when the name isn't the kind's own. */
export function providerLabel(u: ComputerCloudUse, t: T): string {
  const kind = t(`vcloud.kind.${u.kind}`);
  return u.name === kind ? kind : t('vcloud.named', { name: u.name, kind });
}

/** The lines Settings > Voice shows: hearing and speaking when either uses a provider, else one line. */
export function computerCloudLines(c: ComputerCloud, computer: string, t: T): string[] {
  if (!c.hearing && !c.speaking) return [t('vcloud.none', { computer })];
  const say = (u: ComputerCloudUse | undefined) => (u ? providerLabel(u, t) : t('vcloud.own'));
  return [t('vcloud.hearing', { provider: say(c.hearing) }), t('vcloud.speaking', { provider: say(c.speaking) })];
}
