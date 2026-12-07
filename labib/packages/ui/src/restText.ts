/** The strings of Settings › General's "Rest when idle" (labib/packages/hibernate; i18n.ts adds them to Labib's tables). */
export const REST_EN: Record<string, string> = {
  'labib.rest.group': 'Memory',
  'labib.rest.title': 'Rest when idle',
  'labib.rest.desc': 'When nothing has gone on for a while (no bot working, no window open, no phone connected), Labib closes itself and leaves a small program of a few MB in place of its usual 600 MB or more. It starts again by itself when a routine is due, a Telegram message arrives, your phone connects, or you click its tray icon or open Labib.',
  'labib.rest.delay': 'Rest after',
  'labib.rest.delay.desc': 'How long Labib waits with nothing going on.',
  'labib.rest.after.30': '30 minutes',
  'labib.rest.after.60': '1 hour',
  'labib.rest.after.120': '2 hours',
  'labib.rest.after.240': '4 hours',
  'labib.rest.after.480': '8 hours',
  'labib.rest.slack': 'While a Slack or Discord bot is connected, Labib stays awake: their messages wouldn’t wait for it.',
};

export const REST_AR: Record<string, string> = {
  'labib.rest.group': 'الذاكرة',
  'labib.rest.title': 'الراحة عند الخمول',
  'labib.rest.desc': 'حين لا يجري شيء لمدة (لا وكيل يعمل، ولا نافذة مفتوحة، ولا جوال متصل) يغلق لبيب نفسه ويُبقي برنامجًا صغيرًا ببضعة ميغابايت بدل 600 ميغابايت أو أكثر. ويعود وحده حين يحين موعد روتين، أو تصل رسالة من تيليجرام، أو يتصل جوالك، أو تنقر أيقونته في شريط النظام أو تفتح لبيب.',
  'labib.rest.delay': 'الراحة بعد',
  'labib.rest.delay.desc': 'كم ينتظر لبيب دون أي نشاط.',
  'labib.rest.after.30': '30 دقيقة',
  'labib.rest.after.60': 'ساعة',
  'labib.rest.after.120': 'ساعتين',
  'labib.rest.after.240': '4 ساعات',
  'labib.rest.after.480': '8 ساعات',
  'labib.rest.slack': 'ما دام بوت سلاك أو ديسكورد متصلًا يبقى لبيب مستيقظًا، لأن رسائلهما لا تنتظره.',
};
