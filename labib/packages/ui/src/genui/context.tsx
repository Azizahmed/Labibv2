import { createContext, useContext, type ReactNode } from 'react';
import type { UiEvent } from '@labib/genui';
import type { Lang } from '@labib/catalogue';

/** What a card's pieces need from where it is drawn. */
export interface CardEnv {
  lang: Lang;
  /** sends the user's event on this card; rejects with words fit for the user */
  send(ev: UiEvent): Promise<void>;
  /** opens a web link in the user's browser */
  openUrl(url: string): void;
  /** the chat's own markdown (a declarative card's Text) */
  markdown(text: string): ReactNode;
  /** an event is on its way (buttons wait) */
  busy: boolean;
  /** the buttons pressed on the card, newest last */
  picks: readonly { action: string; item?: string }[];
}

export const CardEnvContext = createContext<CardEnv | null>(null);

export function useCardEnv(): CardEnv {
  const env = useContext(CardEnvContext);
  if (!env) throw new Error('A card piece outside its card');
  return env;
}

/** Numbers in the interface's language, Latin digits in both (Saudi apps' own habit). */
export function numberFormat(lang: Lang, o: Intl.NumberFormatOptions = {}): Intl.NumberFormat {
  try { return new Intl.NumberFormat(lang === 'ar' ? 'ar-SA-u-nu-latn' : 'en', o); } catch { return new Intl.NumberFormat('en', o); }
}

export function formatValue(v: unknown, lang: Lang, format = 'text', currency?: string): string {
  if (v === null || v === undefined || v === '') return '';
  if (typeof v === 'boolean') return v ? '✓' : '—';
  const n = typeof v === 'number' ? v : format !== 'text' && format !== 'date' && /^-?\d+(\.\d+)?$/.test(String(v).trim()) ? Number(v) : NaN;
  try {
    if (format === 'currency' && Number.isFinite(n)) return numberFormat(lang, { style: 'currency', currency: currency ?? 'SAR', maximumFractionDigits: 2 }).format(n);
    if (format === 'percent' && Number.isFinite(n)) return numberFormat(lang, { style: 'percent', maximumFractionDigits: 1 }).format(n / 100);
    if ((format === 'number' || typeof v === 'number') && Number.isFinite(n)) return numberFormat(lang, { maximumFractionDigits: 2 }).format(n);
    if (format === 'date') {
      const d = new Date(String(v));
      if (!Number.isNaN(d.getTime()) && /\d{4}-\d{2}-\d{2}/.test(String(v))) return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-SA-u-nu-latn-ca-gregory' : 'en', { dateStyle: 'medium' }).format(d);
    }
  } catch { /* fall through to the words as given */ }
  return String(v);
}

/** Direction of a piece of text by its first strong letter (Arabic in an English card, and the other way round). */
export function dirOf(text: string): 'rtl' | 'ltr' | undefined {
  const m = /[\p{L}]/u.exec(text);
  if (!m) return undefined;
  return /[֐-ࣿיִ-﷿ﹰ-﻿]/.test(m[0]) ? 'rtl' : 'ltr';
}
