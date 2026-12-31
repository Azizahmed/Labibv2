/**
 * One card of each kind, filled in as a bot would, plus a loading and a failed one: the app's preview shows them
 * (`?thread=cards` in the mock window), and they are what a person reading the code can look at to see the props.
 */
import { cardPart } from './card';
import { checkProps, type ComponentPart } from './schema';

/** a made-up club's badge for the sample match: a plain shield in two colours, drawn here so the preview needs no file */
const badge = (fill: string, stripe: string): string => `data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><path d="M24 3 43 9v14c0 11-7.6 18.6-19 22C12.600 41.600 5 34 5 23V9z" fill="${fill}"/><path d="M12 18h24M14 28h20" stroke="${stripe}" stroke-width="4" stroke-linecap="round"/></svg>`,
)}`;

const SAMPLE_PROPS: { id: string; kind: string; props: Record<string, unknown> }[] = [
  {
    id: 'cmp_sample_tasks', kind: 'tasks', props: {
      title: 'Before the trip', subtitle: 'Tick them off as you go',
      items: [
        { id: 'passport', text: 'Renew passport', done: true },
        { id: 'visa', text: 'Apply for the Schengen visa', due: 'Thu', note: 'VFS Riyadh, 10 am' },
        { id: 'hotel', text: 'Book the hotel in Lisbon' },
        { id: 'sim', text: 'شريحة اتصال دولية' },
      ],
    },
  },
  {
    id: 'cmp_sample_cards', kind: 'cards', props: {
      title: 'Flights to Lisbon', subtitle: 'Fri 12 Dec · 1 adult · economy',
      items: [
        { id: 'tp', title: 'TAP · RUH → LIS', subtitle: '08:40 → 15:10 · 1 stop (CAI)', badge: 'Cheapest', price: '2,140 SAR', fields: [{ label: 'Duration', value: '9h 30m' }, { label: 'Bags', value: '23 kg' }], actions: [{ id: 'book', label: 'Book', style: 'primary' }, { id: 'details', label: 'Details' }] },
        { id: 'ek', title: 'Emirates · RUH → LIS', subtitle: '02:15 → 13:05 · 1 stop (DXB)', badge: 'Fastest', price: '2,890 SAR', fields: [{ label: 'Duration', value: '7h 50m' }, { label: 'Bags', value: '30 kg' }], actions: [{ id: 'book', label: 'Book', style: 'primary' }, { id: 'details', label: 'Details' }] },
      ],
    },
  },
  {
    id: 'cmp_sample_table', kind: 'table', props: {
      title: 'Laptops under 6,000 SAR',
      columns: [{ key: 'model', label: 'Model' }, { key: 'cpu', label: 'Chip' }, { key: 'ram', label: 'RAM', format: 'number', align: 'end' }, { key: 'price', label: 'Price', format: 'currency', currency: 'SAR' }, { key: 'score', label: 'Battery', format: 'percent' }],
      rows: [
        { model: 'MacBook Air 13', cpu: 'M4', ram: 16, price: 4599, score: 92 },
        { model: 'ThinkPad X1 Carbon', cpu: 'Core Ultra 7', ram: 32, price: 5899, score: 78 },
        { model: 'Dell XPS 13', cpu: 'Snapdragon X', ram: 16, price: 5299, score: 88 },
      ],
      highlight: [0], caption: 'Prices from Jarir, today.',
    },
  },
  {
    id: 'cmp_sample_chart', kind: 'chart', props: {
      title: 'Spending by month', kind: 'bar', unit: 'SAR',
      labels: ['Jul', 'Aug', 'Sep', 'Oct', 'Nov'],
      series: [{ name: 'Food', values: [1800, 2100, 1650, 2300, 1900] }, { name: 'Transport', values: [600, 750, 820, 540, 700] }],
    },
  },
  {
    id: 'cmp_sample_line', kind: 'chart', props: {
      title: 'Riyadh this week', kind: 'area', unit: '°C',
      labels: ['Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
      series: [{ name: 'High', values: [27, 28, 26, 25, 27, 29, 30] }, { name: 'Low', values: [14, 15, 13, 12, 14, 16, 17] }],
    },
  },
  {
    id: 'cmp_sample_pie', kind: 'chart', props: {
      title: 'Where November went', kind: 'donut', unit: 'SAR',
      labels: ['Rent', 'Food', 'Transport', 'Fun'], series: [{ name: 'November', values: [4500, 1900, 700, 650] }],
    },
  },
  {
    id: 'cmp_sample_stats', kind: 'stats', props: {
      title: 'Store this week',
      items: [
        { label: 'Orders', value: 342, change: '+18%', trend: 'up' },
        { label: 'Revenue', value: '48.2K', unit: 'SAR', change: '+9%', trend: 'up' },
        { label: 'Refunds', value: 7, change: '+3', trend: 'up', good: 'down' },
        { label: 'Avg. delivery', value: '1.8', unit: 'days', trend: 'flat' },
      ],
    },
  },
  {
    id: 'cmp_sample_timeline', kind: 'timeline', props: {
      title: 'Moving the website', items: [
        { id: 'a', time: 'Mon', title: 'Back up the old site', status: 'done' },
        { id: 'b', time: 'Tue', title: 'Point the domain to the new host', status: 'current', detail: 'DNS can take a few hours' },
        { id: 'c', time: 'Wed', title: 'Check forms and email', status: 'upcoming' },
      ],
    },
  },
  {
    id: 'cmp_sample_invoice', kind: 'invoice', props: {
      title: 'Invoice for Acme', number: 'INV-2026-114', date: '29 Nov 2026', due: '29 Dec 2026', status: 'sent',
      from: { name: 'Aziz Studio', lines: ['Riyadh', 'VAT 300123456700003'] }, to: { name: 'Acme Trading Co.', lines: ['Jeddah'] },
      currency: 'SAR', taxRate: 15,
      lines: [{ description: 'Brand identity', qty: 1, unitPrice: 8000 }, { description: 'Website pages', qty: 6, unitPrice: 1200 }],
      notes: 'Bank transfer to SA03 8000 0000 6080 1016 7519.',
    },
  },
  {
    // item 75: a match's score box and the news under it, as an agent answers a routine in Arabic (made-up clubs)
    id: 'cmp_sample_match', kind: 'match', props: {
      title: 'نتيجة مباراة الأمس', competition: 'دوري المحترفين · الجولة 12', status: 'finished',
      home: { name: 'الصقور', logo: badge('#0f766e', '#99f6e4'), score: 3, scorers: [{ name: 'سالم الحربي', minute: '12' }, { name: 'ماجد العتيبي', minute: '45+2', note: 'ركلة جزاء' }, { name: 'سالم الحربي', minute: '78' }] },
      away: { name: 'النخيل', logo: badge('#b45309', '#fde68a'), score: 1, scorers: [{ name: 'فهد القحطاني', minute: '60' }] },
      date: 'الثلاثاء 8 ديسمبر 2026، 21:00', venue: 'ملعب المدينة الرياضية، الرياض',
      source: 'الموقع الرسمي للدوري', url: 'https://league.example/matches/1204',
    },
  },
  {
    id: 'cmp_sample_news', kind: 'cards', props: {
      title: 'أخبار الفريق اليوم',
      items: [
        { id: 'n1', title: 'المدرب يعلن قائمة مباراة السبت', description: 'القائمة تضم 23 لاعبا، ويعود الحارس الأساسي بعد غياب مباراتين.', source: 'الموقع الرسمي للنادي', date: '9 ديسمبر 2026', url: 'https://club.example/news/881' },
        { id: 'n2', title: 'مفاوضات لتجديد عقد قائد الفريق', description: 'مصدر واحد فقط ذكر الخبر، ولم يؤكده النادي.', source: 'صحيفة الملاعب', date: '9 ديسمبر 2026', unconfirmed: true, url: 'https://almalaeb.example/a/5512' },
      ],
    },
  },
  { id: 'cmp_sample_app', kind: 'app', props: { name: 'الفواتير والعملاء', url: 'https://app.jadawl.site/page/1', approval: true } },
  {
    id: 'cmp_sample_screens', kind: 'screens', props: {
      title: 'ثلاث أفكار للشاشة الأولى',
      items: [
        { id: 'day', piece: 'day', title: 'يوم كل طبيب', why: 'من يأتي ومتى، والفراغ بين المواعيد', line: 'هند عند د. ريم الآن', names: ['د. ريم', 'د. سامي', 'د. هالة', 'هند', 'ماجد', 'نوف'] },
        { id: 'rooms', piece: 'building', title: 'الغرف الآن', why: 'أي غرفة مشغولة، ومن ينتظر', line: 'غرفتان فارغتان الآن', names: ['غرفة 1', 'غرفة 2', 'غرفة 3', 'غرفة 4'] },
        { id: 'calls', piece: 'list', title: 'المطلوب الآن', why: 'من تتصل بهم الاستقبال قبل موعدهم', line: 'بقي 3 مرضى للاتصال بهم', names: ['نوف المطيري', 'أمل الدوسري', 'ريان القحطاني'] },
      ],
    },
  },
  {
    id: 'cmp_sample_ui', kind: 'ui', props: {
      title: 'Book a call', sendDataModel: true,
      components: [
        { id: 'root', component: 'Column', children: ['intro', 'name_row', 'topic', 'when', 'agree', 'go'] },
        { id: 'intro', component: 'Text', text: 'Pick a time and I’ll send the invite.', variant: 'caption' },
        { id: 'name_row', component: 'Row', children: ['name', 'email'] },
        { id: 'name', component: 'TextField', label: 'Name', value: { '@path': '/name' }, weight: 1 },
        { id: 'email', component: 'TextField', label: 'Email', value: { '@path': '/email' }, weight: 1 },
        { id: 'topic', component: 'ChoicePicker', label: 'About', displayStyle: 'chips', options: [{ label: 'Pricing', value: 'pricing' }, { label: 'A demo', value: 'demo' }, { label: 'Support', value: 'support' }], value: { '@path': '/topic' } },
        { id: 'when', component: 'DateTimeInput', label: 'When', enableDate: true, enableTime: true, value: { '@path': '/when' } },
        { id: 'agree', component: 'CheckBox', label: 'Send me a reminder an hour before', value: { '@path': '/remind' } },
        { id: 'go', component: 'Button', variant: 'primary', child: 'go_label', action: { event: { name: 'book_call', context: { who: { '@path': '/name' }, when: { '@path': '/when' } } } } },
        { id: 'go_label', component: 'Text', text: 'Book the call' },
      ],
      dataModel: { name: 'Sara', email: '', topic: ['demo'], when: '', remind: true },
    },
  },
];

/** The samples as chat parts, checked as the computer checks a bot's. */

export function sampleCards(): ComponentPart[] {
  const ready = SAMPLE_PROPS.map(({ id, kind, props }) => {
    const c = checkProps(kind, props);
    if (!c.ok) throw new Error(`sample ${id}: ${c.error}`);
    return cardPart({ id, kind, status: 'ready', props: c.props, rev: 1 });
  });
  return [
    ...ready,
    cardPart({ id: 'cmp_sample_loading', kind: 'cards', status: 'loading', message: 'Searching hotels in Lisbon…', props: { title: 'Hotels in Lisbon' }, rev: 1 }),
    cardPart({ id: 'cmp_sample_error', kind: 'table', status: 'error', message: 'Jarir’s site didn’t answer; I’ll try again in a minute.', props: { title: 'Prices' }, rev: 2 }),
  ];
}
