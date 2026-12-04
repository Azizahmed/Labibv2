/**
 * A demo computer for the phone: a real Labib core (AppuBot's gateway, chats, threads and the cards' host, as the app
 * runs them) with a fake agent runtime whose bot answers from a script, so the phone can be tried against real data
 * without an AI agent or the desktop app.
 *
 *   pnpm -C labib/mobile demo                  # port 7895; the emulator reaches this machine at 10.0.2.2
 *   pnpm -C labib/mobile demo -- --host 192.168.1.20 --port 7900 --data ~/labib-demo
 *
 * It prints a `labib://pair?...` link (and writes it to <data>/pair-url.txt); open it on the phone
 * (`adb shell am start -d '<link>'`), or paste it on the pairing screen. The bot ("Labib") answers what you send:
 * - "cards" (and the first message the demo sends itself): every kind of card, a loading one and a failed one
 * - "form": a form with every field type the phone draws (the turn waits until it is answered)
 * - "question": a multiple-choice question
 * - "routine": an Allow card for a routine
 * - "files": a picture and a file
 * - "approve": a command that needs your permission (the Approvals tab)
 * - "expenses": a table (loading, then filled in), a chart and an expense to Approve or Reject, one after another, as
 *   a call's canvas shows them while you talk
 * - the phone's "Teach as a routine": a skill saved for the bot (`routine-…`), shown in its settings
 * - anything else: a short Markdown reply
 * A line typed into this terminal is sent to the bot's chat as you (say "expenses" while a call is on, from here).
 * A second bot ("Ledger") and a group are there for the lists; My tasks and Notes have a few of the person's and one Ledger wrote. Ctrl+C stops it; its data is in a temporary folder.
 */
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GatewayClient } from '@appubot/client';
import { buildPairUrl } from '@appubot/protocol';
import { sampleCards } from '@labib/genui';
import { genuiFromCore } from '@labib/genui/host';
import { addDays, dayKey } from '@labib/tasks';
import { createTasksHost } from '@labib/tasks/host';
import { createNotesHost } from '@labib/notes/host';
import { createCore } from '../../../apps/desktop/src/main/core/app';
import { FakeRuntime } from '../../../apps/desktop/src/main/core/testing/fakeRuntime';
import { RpcError, silentLogger } from '../../../apps/desktop/src/main/core/util';

const arg = (name: string, fallback: string): string => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 && process.argv[i + 1] ? process.argv[i + 1]! : fallback;
};
const PORT = Number(arg('port', '7895'));
const HOST = arg('host', '10.0.2.2');

// `--data <folder>` keeps the computer (its bots, chats and the paired phone) from one run to the next
const kept = arg('data', '');
if (kept && !existsSync(kept)) mkdirSync(kept, { recursive: true });
const root = kept || mkdtempSync(join(tmpdir(), 'labib-demo-'));
const fresh = !existsSync(join(root, 'data', 'bots.json'));
const dataDir = join(root, 'data');
let runtime!: FakeRuntime;
const core = createCore({
  paths: { dataDir, botsRoot: join(root, 'bots'), filesDir: join(dataDir, 'files'), logsDir: join(root, 'logs'), bridgePath: '/nonexistent/bridge.mjs' },
  runtime: (hooks) => (runtime = new FakeRuntime(hooks)),
  openExternal: () => undefined, openTerminal: () => undefined, nativeNotify: () => undefined,
  version: '0.0.0-demo', hostName: 'Demo computer', log: silentLogger, validate: true, port: PORT, quiet: true,
  computerBackends: () => [], helperTransport: () => null,
  genui: (ctx) => genuiFromCore(ctx),
  // My tasks, as the desktop has them (the Tasks tab)
  tasks: (ctx) => createTasksHost(ctx, { fail: (code, message) => new RpcError(code, message) }),
  // Notes, as the desktop keeps them (the Tasks tab's Notes side)
  notes: (ctx) => createNotesHost(ctx, { fail: (code, message) => new RpcError(code, message) }),
});

async function connect(token: string, id: string): Promise<GatewayClient> {
  const c = new GatewayClient({ baseUrl: `http://127.0.0.1:${core.gateway.port}`, token, device: { id, name: id, platform: 'cli' }, WebSocketImpl: globalThis.WebSocket, callTimeoutMs: 30 * 60_000 });
  await new Promise<void>((resolve, reject) => {
    const off = c.onState((s, err) => { if (s === 'connected') { off(); resolve(); } if (s === 'unauthorized') { off(); reject(new Error(`unauthorized: ${err}`)); } });
    c.connect();
  });
  return c;
}

/** Files the bot sends: a picture (the brand's icon) and a small spreadsheet, in its temp folder. */
function demoFiles(): { picture: string; sheet: string } {
  const picture = join(root, 'owl.png');
  copyFileSync(join(__dirname, '../../packages/brand/assets/icons/icon-512.png'), picture);
  const sheet = join(root, 'november-spending.csv');
  writeFileSync(sheet, 'Category,Amount (SAR)\nRent,4500\nFood,1900\nTransport,700\nFun,650\n');
  return { picture, sheet };
}

async function main(): Promise<void> {
  await core.start();
  await core.services.providers.refresh();
  const bot = core.services.bots.list()[0]!;
  if (fresh) {
    core.services.bots.update(bot.id, { name: 'Labib', job: 'Your helper on this computer' });
    const ledger = core.services.bots.create({ name: 'Ledger', providerId: bot.providerId, job: 'Invoices and VAT' } as never);
    core.services.groups.create({ name: 'Trip planning', botIds: [bot.id, ledger.id] });
  }
  const threadId = core.services.threads.chatFor(bot.id).id;
  const owner = await connect(core.ownerToken, 'demo-owner');
  const agent = await connect(core.ctx.auth.issueAgentToken({ botId: bot.id, threadId }), 'demo-agent');
  const files = demoFiles();
  // My tasks: a few of the person's, one overdue and one due today, and one Ledger captured from its chat (`--lang ar`: in Arabic)
  if (fresh) {
    const ar = arg('lang', 'en') === 'ar';
    const today = dayKey(new Date());
    const add = (p: Record<string, unknown>) => owner.call('tasks.add', p as never);
    await add({ title: ar ? 'تجديد استمارة السيارة' : 'Renew the car registration (Istimara)', priority: 'high', due: addDays(today, -2) });
    const trip = await add({ title: ar ? 'التخطيط لرحلة الرياض' : 'Plan the Riyadh trip', status: 'in_progress', due: addDays(today, 5) });
    await add({ title: ar ? 'حجز الطيران' : 'Book the flights', parentId: trip.id, priority: 'urgent' });
    await add({ title: ar ? 'حجز الفندق' : 'Book the hotel', parentId: trip.id });
    await add({ title: ar ? 'إرسال تقرير الربع' : 'Send the quarterly report', status: 'done', due: addDays(today, -1) });
    const ledgerBot = core.services.bots.list().find((b) => b.name === 'Ledger');
    if (ledgerBot) {
      const ledger = await connect(core.ctx.auth.issueAgentToken({ botId: ledgerBot.id, threadId: core.services.threads.chatFor(ledgerBot.id).id }), 'demo-ledger');
      await ledger.call('tasks.add', { title: ar ? 'سداد فاتورة الكهرباء' : 'Pay the electricity bill', due: today });
      // Notes: one Ledger wrote from its chat
      await ledger.call('notes.add', ar
        ? { title: 'ملخص: أسعار المنافسين', body: 'قارنتُ خمسة منافسين:\n\n- اثنان يحاسبان لكل مستخدم\n- ثلاثة يحاسبون لكل وكيل\n\nالوسيط **120 ريالًا** شهريًا.', tags: ['بحث'] }
        : { title: 'Summary: competitor prices', body: 'I compared five competitors:\n\n- Two charge per seat\n- Three charge per bot\n\nThe median is **120 SAR** a month.', tags: ['Research'] });
    }
    // Notes: a few of the person's, one in the other language
    await owner.call('notes.add', ar
      ? { title: 'Client call notes', body: '## Points\n- The client wants a full Arabic version\n- [ ] Send the proposal before Sunday', tags: ['اجتماع'] }
      : { title: 'ملاحظات الاجتماع مع العميل', body: '## النقاط\n- طلب العميل نسخة عربية كاملة\n- [ ] إرسال العرض قبل الأحد', tags: ['Meeting'] });
    await owner.call('notes.add', ar
      ? { title: 'أفكار للموقع', body: 'صفحة رئيسية أوضح:\n\n1. جملة واحدة عمّا يفعله لبيب\n2. مقطع قصير لوكيل يعمل\n3. الأسعار بالريال', tags: ['أفكار'] }
      : { title: 'Ideas for the website', body: 'A cleaner landing page:\n\n1. One sentence on what Labib does\n2. A short video of a bot at work\n3. Prices in SAR', tags: ['Ideas'] });
    await owner.call('notes.add', ar
      ? { title: 'اجتماع الفريق — مراجعة الميزانية', body: '## البنود\n- [x] أرقام الربع الأول\n- [ ] مصروفات التسويق\n- [ ] خطة التوظيف\n\n**التالي:** ترسل نورة الجدول المعدّل يوم *الخميس*.', tags: ['اجتماع'], pinned: true }
      : { title: 'Team meeting — budget review', body: '## Agenda\n- [x] Q1 numbers\n- [ ] Marketing spend\n- [ ] Hiring plan\n\n**Next:** Noura sends the revised sheet by *Thursday*.', tags: ['Meeting'], pinned: true });
  }

  runtime.reply = async (text) => {
    // a button pressed on a card comes with the core's note of what was pressed: answer that
    const pressed = /the user pressed “([^”]+)”[^\]]*?(?:on “([^”]+)”)?/.exec(text);
    if (pressed) return `On it: **${pressed[1]}**${pressed[2] ? ` for ${pressed[2]}` : ''}. I’ll confirm here when it’s done.`;
    // "Teach as a routine" from the phone (src/core/team.ts `teachPrompt`): the bot keeps the workflow as a skill
    const taught = /save_skill[^\n]*?(routine-[a-z0-9-]+)/.exec(text);
    if (taught) {
      const arabic = /[\u0600-\u06FF]/.test(text);
      const trigger = (/(?:Trigger|المُشغِّل): ([^\n]+)/.exec(text)?.[1] ?? '').trim();
      const name = (/(?:called “|اسمه «)([^”»]+)/.exec(text)?.[1] ?? taught[1]!).trim();
      await agent.call('agent.saveSkill', {
        name: taught[1]!,
        description: `${arabic ? 'روتين: ' : 'Routine: '}${trigger}`,
        body: `# ${name}\n\nTrigger: ${trigger}\n\n1. Read what the person asks for.\n2. Gather what it needs.\n3. Answer in the same shape as last time.\n`,
      });
      return arabic ? `حفظت الروتين **${name}**: سأتبع خطواته كلما طلبت «${trigger}».` : `Saved the routine **${name}**: I’ll follow its steps whenever you ask “${trigger}”.`;
    }
    const said = text.toLowerCase();
    if (said.includes('form')) {
      await agent.call('agent.ui', { op: 'show', args: { component: 'cards', status: 'loading', message: 'Searching flights for you…', props: { title: 'Flights to Lisbon' } } });
      const r = await agent.call('agent.askForm', {
        question: 'Passenger details for the Lisbon flight',
        submit: 'Send',
        fields: [
          { id: 'name', label: 'Full name (as in the passport)', type: 'text', required: true, options: [] },
          { id: 'email', label: 'Email', type: 'email', required: true, options: [], placeholder: 'you@example.com' },
          { id: 'bags', label: 'Checked bags', type: 'number', required: false, options: [], value: '1' },
          { id: 'seat', label: 'Seat', type: 'choice', required: false, options: ['Window', 'Aisle', 'No preference'] },
          { id: 'meals', label: 'Meals', type: 'multichoice', required: false, options: ['Vegetarian', 'Halal', 'No nuts'] },
          { id: 'date', label: 'Travel date', type: 'date', required: true, options: [] },
          { id: 'time', label: 'Earliest departure', type: 'time', required: false, options: [] },
          { id: 'insurance', label: 'Add travel insurance', type: 'toggle', required: false, options: [] },
          { id: 'rating', label: 'How was booking last time?', type: 'rating', required: false, options: [] },
          { id: 'notes', label: 'Anything else', type: 'longtext', required: false, options: [], hint: 'Wheelchair, a connecting flight…' },
        ],
      });
      return r.declined ? 'No problem, I won’t book it.' : `Thanks! Got it: ${JSON.stringify(r.values)}`;
    }
    if (said.includes('question')) {
      const r = await agent.call('agent.ask', { question: 'Which hotel area do you prefer in Lisbon?', options: ['Baixa', 'Alfama', 'Belém'] });
      return `**${r.answer ?? 'No answer'}** it is. I’ll look there.`;
    }
    if (said.includes('routine')) {
      await agent.call('agent.routines.create', { name: 'Weekly spending summary', prompt: 'Summarise my spending this week as a chart and a table.', schedule: '0 17 * * 4' });
      return 'Done.';
    }
    if (said.includes('file')) {
      await agent.call('agent.sendFile', { path: files.picture, caption: 'The owl' });
      await agent.call('agent.sendFile', { path: files.sheet });
      return 'Here’s the picture and the spreadsheet.';
    }
    if (said.includes('expense')) {
      const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
      const shown = await agent.call('agent.ui', { op: 'show', args: { component: 'table', status: 'loading', message: 'Reading the expense sheet…', props: { title: 'Team expenses this week' } } }) as { text: string };
      const id = /Shown in the chat: (\S+)/.exec(shown.text)?.[1] ?? '';
      await pause(1200);
      await agent.call('agent.ui', { op: 'update', args: { id, status: 'ready', props: {
        title: 'Team expenses this week', caption: 'One is over the 1,000 SAR limit.', highlight: [2],
        columns: [{ key: 'who', label: 'Who' }, { key: 'what', label: 'What' }, { key: 'amount', label: 'Amount', format: 'currency', currency: 'SAR' }],
        rows: [{ who: 'Sara', what: 'Client lunch', amount: 420 }, { who: 'Omar', what: 'Taxi to the airport', amount: 185 }, { who: 'Lina', what: 'Team dinner', amount: 1240 }],
      } } });
      await pause(900);
      await agent.call('agent.ui', { op: 'show', args: { component: 'chart', props: { title: 'By person', kind: 'bar', unit: 'SAR', labels: ['Sara', 'Omar', 'Lina'], series: [{ name: 'This week', values: [420, 185, 1240] }] } } });
      await pause(900);
      await agent.call('agent.ui', { op: 'show', args: { component: 'cards', props: {
        title: 'Approve Lina’s team dinner?', subtitle: '1,240 SAR · over the 1,000 SAR limit',
        items: [{ id: 'dinner', title: 'Team dinner · Najd Village', subtitle: 'Tue 25 Nov · 8 people', fields: [{ label: 'Amount', value: '1,240 SAR' }, { label: 'Limit', value: '1,000 SAR' }] }],
        actions: [{ id: 'approve', label: 'Approve', style: 'primary' }, { id: 'reject', label: 'Reject', style: 'danger' }],
      } } });
      return 'Lina’s dinner is over the limit: approve or reject it.';
    }
    if (said.includes('approve')) return undefined; // the fake runtime's own turn: a command that asks for permission
    if (said.includes('card') || said.includes('show')) {
      await agent.call('agent.say', { text: 'Here they are:' });
      for (const p of sampleCards()) {
        if (p.status === 'loading') continue; // a card loading at the end of a turn turns into a failed one
        await agent.call('agent.ui', { op: 'show', args: { component: p.kind, status: p.status, ...(p.message ? { message: p.message } : {}), props: p.props } });
      }
      return 'Tick, add or press anything: I’ll hear about it.';
    }
    return `You said: _${text.slice(0, 200)}_\n\nTry **cards**, **form**, **question**, **routine**, **files** or **approve**.`;
  };

  // a first turn, so the chat has the cards in it before the phone pairs
  if (fresh) {
    const done = new Promise<void>((resolve) => {
      const off = core.ctx.bus.on((e) => { if (e.event === 'message.completed' && (e.payload as { threadId: string }).threadId === threadId) { off(); resolve(); } });
    });
    await owner.call('chat.send', { threadId, text: 'Show me what cards you can make.' });
    await done;
  }

  const pairing = await owner.call('pairing.start', { ttlSec: 3600 });
  const url = buildPairUrl({ hosts: [HOST], port: core.gateway.port, code: pairing.code, hostName: 'Demo computer', ...(pairing.connectKey ? { connectKey: pairing.connectKey } : {}) });
  writeFileSync(join(dataDir, 'pair-url.txt'), url);
  console.log(`Demo computer on port ${core.gateway.port}, data in ${root}`);
  console.log(`Pairing code ${pairing.code} (an hour). Link:\n${url}`);
  console.log(`On the emulator: adb shell am start -d '${url}'`);
  // `--outward <seconds>`: every so often the bot is about to send an email through the core's own countdown with
  // Undo (labib/packages/outward); the email goes nowhere, the log says whether it ran
  const every = Number(arg('outward', '0'));
  if (every > 0) {
    const once = () => {
      void core.services.outward.hold({ botId: bot.id, threadId: core.services.threads.chatFor(bot.id).id }, ['GMAIL_SEND_EMAIL'],
        async () => { console.log('outward: the countdown ended, the email "ran"'); return 'ran'; },
        (_kind, outcome) => { console.log(`outward: not run (${outcome})`); return outcome; });
    };
    setTimeout(once, 10_000);
    setInterval(once, every * 1000);
  }
  // a line typed here is said in the bot's chat as you (its current chat: the one a phone's call is in)
  process.stdin.setEncoding('utf8');
  let typed = '';
  process.stdin.on('data', (chunk: string) => {
    typed += chunk;
    const lines = typed.split('\n');
    typed = lines.pop() ?? '';
    for (const text of lines.map((l) => l.trim()).filter(Boolean)) {
      const current = core.services.threads.chatFor(bot.id).id;
      owner.call('chat.send', { threadId: current, text }).catch((e: unknown) => console.error(e));
    }
  });
}

main().catch((e) => { console.error(e); process.exit(1); });
process.on('SIGINT', () => { void core.stop().finally(() => process.exit(0)); });
