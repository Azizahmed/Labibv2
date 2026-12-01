/**
 * Settings › Team's "AI sign-ins" (in place of AppuBot's two choice cards): a team's computer always gives each person
 * their own logins (the owner's decision, 2026-12-01: shared logins are retired, since most AI plans are for one
 * person). One card that says so, the same for admins and members. Drawn inside the settings page's own group.
 */
import type { ComponentType, ReactNode } from 'react';
import { t } from '@appubot/chat-core';

export interface TeamLoginsProps {
  SettingsGroup: ComponentType<{ title?: string; description?: ReactNode; bare?: boolean; children: ReactNode }>;
}

export function TeamLogins({ SettingsGroup }: TeamLoginsProps) {
  return (
    <SettingsGroup title={t('labib.accounts.team.title')} description={t('labib.accounts.team.desc')} bare>
      <div className="squircle flex items-start gap-3 rounded-card bg-[color-mix(in_srgb,var(--ab-accent)_8%,var(--ab-surface))] p-4 shadow-[inset_0_0_0_2px_var(--ab-accent)]" data-team-logins="own">
        <svg aria-hidden viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="mt-0.5 shrink-0 text-accent">
          <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" /><circle cx="12" cy="7" r="4" />
        </svg>
        <span className="min-w-0">
          <span className="block text-copy font-semibold text-fg">{t('labib.accounts.team.own')}</span>
          <span className="mt-1 block text-ui leading-5 text-muted">{t('labib.accounts.team.own.desc')}</span>
        </span>
      </div>
      <p className="text-note leading-5 text-muted">{t('labib.accounts.team.note')}</p>
    </SettingsGroup>
  );
}
