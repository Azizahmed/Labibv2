/** What a card's pieces need from where it is drawn: the language, a way to send the person's events, and its state. */
import { createContext, useContext } from 'react';
import type { UiEvent } from '@labib/genui';
import type { CardPart } from '../../core/cards';

export interface CardEnv {
  lang: 'ar' | 'en';
  part: CardPart;
  /** sends the person's event on this card (`chat.ui`); rejects with words fit for the person */
  send(ev: UiEvent): Promise<void>;
  /** opens a web link in the phone's browser */
  openUrl(url: string): void;
  /** the card's own direction (by its words), which a line in the other script reads against */
  dir: 'rtl' | 'ltr';
  /** a button's event is on its way (buttons wait) */
  busy: boolean;
}

export const CardEnvContext = createContext<CardEnv | null>(null);

export function useCardEnv(): CardEnv {
  const env = useContext(CardEnvContext);
  if (!env) throw new Error('A card piece outside its card');
  return env;
}
