/**
 * LABIB: a file's kind and a remote file's progress in the window's language (labib.ft.kind.*, labib.ft.files.*).
 * English is chat-core's `fileKindLabel` and cloud remoteFileCore's `progressLabel` as they say it; a kind Labib has
 * no word for (an extension such as "ZIP", "PDF", "Markdown", "JSON") is kept whole.
 */
import { getLocale, t } from '@appubot/chat-core';
import { iso } from '@labib/ui/appWords';

const KINDS = new Set(['Visual', 'Picture', 'Video', 'Audio', 'Text', 'Spreadsheet', 'Document', 'Slides', 'Archive', 'Calendar', 'Contact', 'File']);

/** "Spreadsheet" / «جدول بيانات», "PDF" kept as it is */
export function fileKindWords(label: string, lang: string = getLocale()): string {
  if (lang !== 'ar') return label;
  return KINDS.has(label) ? t(`labib.ft.kind.${label}`) : iso(label, lang);
}

/** "Downloading 42%" / «جارٍ التنزيل 42%» */
export function progressWords(label: string, lang: string = getLocale()): string {
  if (lang !== 'ar') return label;
  if (label === 'Waking…') return t('labib.ft.files.waking');
  if (label === 'Saving…') return t('labib.ft.files.saving');
  if (label === 'Downloading…') return t('labib.ft.files.downloading');
  const m = /^Downloading (\d+)%$/.exec(label);
  return m ? t('labib.ft.files.downloadingPct', { pct: m[1]! }) : label;
}
