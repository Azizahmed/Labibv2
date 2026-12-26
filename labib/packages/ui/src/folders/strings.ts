/**
 * Settings › Agent capabilities › Folders («المجلدات», `labib.folders.*`): which folders agents may use on this
 * computer (labib/packages/file-access). Spread into i18n.ts.
 */
type Table = Record<string, string>;

export const FOLDERS_EN: Table = {
  'labib.folders.nav': 'Folders',
  'labib.folders.desc': 'The folders agents may open on this computer',
  'labib.folders.title': 'Folders agents may use',
  'labib.folders.intro': 'Each agent may use its own folder and its working folder. Add any other folder here; agents can’t open anything else on this computer, and they won’t ask.',
  'labib.folders.empty': 'No other folders yet. Agents use only their own folders.',
  'labib.folders.add': 'Add folder…',
  'labib.folders.for': 'For',
  'labib.folders.everyAgent': 'All agents',
  'labib.folders.onlyAgent': 'Only {name}',
  'labib.folders.listJoin': ', ',
  'labib.folders.remove': 'Remove',
  'labib.folders.removeLabel': 'Remove {path}',
  'labib.folders.already': 'That folder is already allowed for them.',
  'labib.folders.saveFailed': 'Couldn’t save the folders',
  'labib.folders.restartNote': 'A change reaches each agent at its next message.',
  'labib.folders.sandboxed': 'Everything agents run here is kept to these folders, their commands included.',
  'labib.folders.rulesOnly': 'On this computer Labib can’t fully keep agents to these folders. Claude Code and OpenCode follow them, and so do Labib’s own tools, but other engines’ commands (Codex, Cursor and the rest) may reach other folders.',
  'labib.folders.missing': 'Install bubblewrap (the “bwrap” package) to keep every agent to these folders.',
  'labib.folders.cloud': 'Your cloud computer keeps each agent to its own space already. These folders apply to this computer.',
  'labib.folders.pickOnComputer': 'Choose folders on the computer itself.',
  // a folder ready to add, from a starter that needs it ("Tidy my Downloads", wave 3 #3c)
  'labib.folders.ready': 'Ready to add',
  'labib.folders.readyBody': 'Agents can’t open this folder yet. Allow it and {name} can start.',
  'labib.folders.readyBodyAll': 'Agents can’t open this folder yet. Allow it here.',
  'labib.folders.allow': 'Allow',
  'labib.folders.allowedNow': 'Allowed. Agents can open it from their next message.',
  // under the starter, while Downloads isn't allowed: one tap opens Settings › Folders with it ready
  'labib.folders.downloadsFirst': 'Allow agents to open Downloads first, in one tap.',
};

export const FOLDERS_AR: Table = {
  'labib.folders.nav': 'المجلدات',
  'labib.folders.desc': 'المجلدات المتاحة للوكلاء على هذا الكمبيوتر',
  'labib.folders.title': 'المجلدات التي يستخدمها الوكلاء',
  'labib.folders.intro': 'لكل وكيل مجلده ومجلد عمله. أضف هنا المجلدات الأخرى المسموح بها. لا يفتح الوكلاء غيرها ولا يطلبون ذلك.',
  'labib.folders.empty': 'لا توجد مجلدات أخرى. يستخدم الوكلاء مجلداتهم فقط.',
  'labib.folders.add': 'إضافة مجلد…',
  'labib.folders.for': 'لِمن',
  'labib.folders.everyAgent': 'كل الوكلاء',
  'labib.folders.onlyAgent': '{name} فقط',
  'labib.folders.listJoin': '، ',
  'labib.folders.remove': 'إزالة',
  'labib.folders.removeLabel': 'إزالة {path}',
  'labib.folders.already': 'هذا المجلد مسموح لهم من قبل.',
  'labib.folders.saveFailed': 'تعذّر حفظ المجلدات',
  'labib.folders.restartNote': 'يُطبّق التغيير على كل وكيل مع رسالته التالية.',
  'labib.folders.sandboxed': 'يقتصر عمل الوكلاء وأوامرهم على هذه المجلدات.',
  'labib.folders.rulesOnly': 'لا يمكن فرض حدود المجلدات كاملة على هذا الكمبيوتر. يلتزم بها Claude Code وOpenCode وأدوات لبيب، وقد تصل أوامر المنصات الأخرى (Codex وCursor وغيرهما) إلى مجلدات أخرى.',
  'labib.folders.missing': 'ثبّت bubblewrap (الحزمة «bwrap») لحصر عمل الوكلاء في هذه المجلدات.',
  'labib.folders.cloud': 'على الكمبيوتر السحابي يعمل كل وكيل في مساحته فقط. هذه المجلدات لهذا الكمبيوتر.',
  'labib.folders.pickOnComputer': 'اختر المجلدات من الكمبيوتر نفسه.',
  'labib.folders.ready': 'جاهز للإضافة',
  'labib.folders.readyBody': 'هذا المجلد غير متاح للوكلاء. اسمح به ليبدأ {name}.',
  'labib.folders.readyBodyAll': 'هذا المجلد غير متاح للوكلاء. يمكن السماح به من هنا.',
  'labib.folders.allow': 'السماح',
  'labib.folders.allowedNow': 'تم السماح بالمجلد. يصبح متاحا للوكلاء مع رسالتهم التالية.',
  'labib.folders.downloadsFirst': 'مجلد التنزيلات غير متاح للوكلاء. اسمح به أولا.',
};
