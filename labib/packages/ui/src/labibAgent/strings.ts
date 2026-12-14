/** Labib's own agent, the Office manager (`labib.labibAgent.*`, item 49). Spread into i18n.ts. */
type Table = Record<string, string>;

export const LABIB_AGENT_EN: Table = {
  // the badge beside its name: its tooltip and accessible name
  'labib.labibAgent.badge': 'Labib’s own agent, the Office manager',
  // its role (what it does; it was its name before it was Labib)
  'labib.labibAgent.role': 'Office manager',
  // default <=5-word role line for Labib (the main agent for Labib)
  'labib.labibAgent.roleLine': 'Main Labib office manager',
  // default Office manager capability description
  'labib.labibAgent.job': 'Sees every conversation, talks to any agent, sets Labib up with your approval',
  // where its name would be edited (the bot wizard, the chat's hero)
  'labib.labibAgent.nameFixed': 'This is Labib’s own agent: its name stays as it is.',
  // the first bot's name on a computer with Labib's own agent (office-mcp manager.ts `ASSISTANT_NAME`)
  'labib.labibAgent.assistant': 'Assistant',
};

export const LABIB_AGENT_AR: Table = {
  'labib.labibAgent.badge': 'وكيل لبيب نفسه، مدير المكتب',
  'labib.labibAgent.role': 'مدير المكتب',
  'labib.labibAgent.roleLine': 'الوكيل الرئيسي ومدير مكتب لبيب',
  'labib.labibAgent.job': 'يرى كل المحادثات، ويكلّم أي وكيل، ويضبط لبيب بموافقتك',
  'labib.labibAgent.nameFixed': 'هذا وكيل لبيب نفسه، واسمه ثابت.',
  'labib.labibAgent.assistant': 'المساعد',
};
