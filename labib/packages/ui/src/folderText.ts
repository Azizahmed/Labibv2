/** The folder field's words (`FolderField.tsx`), in English and Arabic (merged into Labib's tables by `./i18n.ts`). */
type Table = Record<string, string>;

export const FOLDER_EN: Table = {
  'labib.folder.choose': 'Choose folder…',
  'labib.folder.choosing': 'Choosing…',
  'labib.folder.type': 'Type a path instead',
  'labib.folder.typeLabel': 'Full path of the folder',
  'labib.folder.none': 'No folder chosen yet',
  'labib.folder.remote': 'Labib is showing your computer in the cloud, and this computer’s folder picker can only open its own folders. Type the folder’s full path on the cloud computer.',
  'labib.folder.notFull': 'Write the folder’s full path, starting from the top of the disk.',
};

export const FOLDER_AR: Table = {
  'labib.folder.choose': 'اختر مجلدًا…',
  'labib.folder.choosing': 'جارٍ الاختيار…',
  'labib.folder.type': 'اكتب المسار بدلًا من ذلك',
  'labib.folder.typeLabel': 'المسار الكامل للمجلد',
  'labib.folder.none': 'لم يُختر مجلد بعد',
  'labib.folder.remote': 'يعرض لبيب الآن كمبيوترك السحابي، ومنتقي المجلدات في هذا الجهاز لا يفتح إلا مجلداته هو. اكتب المسار الكامل للمجلد على الكمبيوتر السحابي.',
  'labib.folder.notFull': 'اكتب المسار الكامل للمجلد، من أعلى القرص.',
};
