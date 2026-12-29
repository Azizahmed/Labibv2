/** The apps the ready agents use, by their own names (jadawel is Labib's own word in Arabic: labib/packages/ui, library/strings.ts). */
import type { Lang } from './strings';

const NAMES: Record<string, string | Record<Lang, string>> = {
  canva: 'Canva', github: 'GitHub', gmail: 'Gmail', googlecalendar: 'Google Calendar', googledocs: 'Google Docs', googledrive: 'Google Drive',
  googlesheets: 'Google Sheets', googleslides: 'Google Slides', outlook: 'Outlook', whatsapp: 'WhatsApp', jadawel: { en: 'Jadawel', ar: 'جداول' },
};

export function appName(lang: Lang, id: string): string {
  const name = NAMES[id];
  if (!name) throw new Error(`no name for the app ${id}`);
  return typeof name === 'string' ? name : name[lang];
}
