/** The folder field's words (`FolderField.tsx`), in English and Arabic (merged into Labib's tables by `./i18n.ts`). */
type Table = Record<string, string>;

export const FOLDER_EN: Table = {
  'labib.folder.choose': 'Choose folder…',
  'labib.folder.choosing': 'Choosing…',
  'labib.folder.type': 'Type a path instead',
  'labib.folder.typeLabel': 'Full path of the folder',
  'labib.folder.none': 'No folder chosen yet',
  'labib.folder.remote': 'Labib is showing your computer in the cloud, and this computer’s folder picker can only open its own folders. Type the folder’s full path on the cloud computer.',
  'labib.folder.there': 'These are the folders of your computer in the cloud.',
  'labib.folder.home': 'Home folder',
  'labib.folder.up': 'Up one folder',
  'labib.folder.this': 'Choose this folder',
  'labib.folder.loading': 'Opening…',
  'labib.folder.empty': 'No folders in here.',
  'labib.folder.more': 'Only the first folders are shown. Type the path for another one.',
  'labib.folder.failed': 'That folder didn’t open. Try another one.',
  'labib.folder.notFull': 'Write the folder’s full path, starting from the top of the disk.',
};

export const FOLDER_AR: Table = {
  'labib.folder.choose': 'اختيار مجلد…',
  'labib.folder.choosing': 'يجري الاختيار…',
  'labib.folder.type': 'اكتب المسار بدلا من ذلك',
  'labib.folder.typeLabel': 'المسار الكامل للمجلد',
  'labib.folder.none': 'لم يُختر مجلد بعد',
  'labib.folder.remote': 'المعروض الآن هو الكمبيوتر السحابي، ونافذة الاختيار تعرض مجلدات هذا الجهاز فقط. اكتب المسار الكامل للمجلد على الكمبيوتر السحابي.',
  'labib.folder.there': 'هذه مجلدات كمبيوترك السحابي.',
  'labib.folder.home': 'المجلد الرئيسي',
  'labib.folder.up': 'المجلد الأعلى',
  'labib.folder.this': 'اختيار هذا المجلد',
  'labib.folder.loading': 'يجري الفتح…',
  'labib.folder.empty': 'لا مجلدات هنا.',
  'labib.folder.more': 'القائمة تعرض أول المجلدات فقط. اكتب المسار لاختيار غيرها.',
  'labib.folder.failed': 'لم يُفتح هذا المجلد. جرّب غيره.',
  'labib.folder.notFull': 'اكتب المسار الكامل للمجلد، من أعلى القرص.',
};
