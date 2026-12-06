/** Labib's own agent, the Office manager (`labib.labibAgent.*`, item 49). Spread into i18n.ts. */
type Table = Record<string, string>;

export const LABIB_AGENT_EN: Table = {
  // the badge beside its name: its tooltip and accessible name
  'labib.labibAgent.badge': 'Labib’s own agent, the Office manager',
  // its role (what it does; it was its name before it was Labib)
  'labib.labibAgent.role': 'Office manager',
  // where its name would be edited (the bot wizard, the chat's hero)
  'labib.labibAgent.nameFixed': 'This is Labib’s own agent: its name stays as it is.',
  // the first bot's name on a computer with Labib's own agent (office-mcp manager.ts `ASSISTANT_NAME`)
  'labib.labibAgent.assistant': 'Assistant',
};

export const LABIB_AGENT_AR: Table = {
  'labib.labibAgent.badge': 'وكيل لبيب نفسه، مدير المكتب',
  'labib.labibAgent.role': 'مدير المكتب',
  'labib.labibAgent.nameFixed': 'هذا وكيل لبيب نفسه، واسمه ثابت.',
  'labib.labibAgent.assistant': 'المساعد',
};
