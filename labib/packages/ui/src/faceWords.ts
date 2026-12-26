/** The face picker's words, with the characters' and the backgrounds' names (@labib/avatar's, shared with the phone). Spread into i18n.ts. */
import { BACKDROP_WORDS, PORTRAIT_WORDS } from '@labib/avatar/core';

type Table = Record<string, string>;

const named = (lang: 'en' | 'ar'): Table => Object.fromEntries([
  ...Object.entries(PORTRAIT_WORDS[lang]).map(([id, name]) => [`labib.face.who.${id}`, name]),
  ...Object.entries(BACKDROP_WORDS[lang]).map(([n, name]) => [`labib.face.bg.${n}`, name]),
]);

export const FACE_EN: Table = {
  'labib.face.tab': 'Faces',
  'labib.face.surprise': 'Surprise me',
  'labib.face.characters': 'Characters',
  'labib.face.background': 'Background',
  'labib.face.change': 'Change {name}’s face',
  'labib.face.preview': 'Face',
  ...named('en'),
};

export const FACE_AR: Table = {
  'labib.face.tab': 'الوجوه',
  'labib.face.surprise': 'فاجئني',
  'labib.face.characters': 'الشخصيات',
  'labib.face.background': 'الخلفية',
  'labib.face.change': 'تغيير وجه {name}',
  'labib.face.preview': 'الوجه',
  ...named('ar'),
};
