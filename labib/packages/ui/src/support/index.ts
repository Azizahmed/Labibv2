/**
 * Support is email to Labib's own address (the owner's decision, 2026-12-01; Jadawel 1171 #25). There is no chat
 * service: nothing about the person (their email, their name) goes to an outside service; the mail app opens with
 * the address and a subject, and the person writes what they choose.
 */
import { t } from '@appubot/chat-core';
import { SITE } from '@labib/brand';

export const SUPPORT_EMAIL = SITE.support;

/** The `mailto:` link that opens the person's mail app, addressed to support, with a subject in their language. */
export function supportMailto(): string {
  return `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(t('labib.support.subject'))}`;
}
