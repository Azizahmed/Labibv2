import { useMemo } from 'react';
import { effortWords } from '@labib/ui/appWords';
import { useWordsKey } from '../../lib/i18n';

/**
 * LABIB: an agent's efforts with their names in the interface's language ("Medium" is «متوسط»; one Labib doesn't know
 * keeps the agent's name), made again when the language or its strings change, not only when the list does (#83: the
 * model picker in Settings › General said «متوسط» after a switch to English until something else redrew it).
 */
export function useEffortNames<E extends { id: string; name: string }>(efforts: readonly E[]): E[] {
  const words = useWordsKey();
  return useMemo(() => efforts.map((e) => ({ ...e, name: effortWords(e) })), [efforts, words]);
}
