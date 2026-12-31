import { describe, expect, it } from 'vitest';
import { applyEvent, applyOps, buttonAction, cardLangOf, cardPart, checkProps, componentText, evalValue, invoiceTotals, setAt, surfaceIssues } from '../src';

describe('checkProps', () => {
  it('fills defaults and gives items ids by position', () => {
    const r = checkProps('tasks', { items: [{ text: 'Buy milk' }, { id: 'eggs', text: 'Eggs', done: true }] });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.props.items).toEqual([{ id: '1', text: 'Buy milk', done: false }, { id: 'eggs', text: 'Eggs', done: true }]);
    expect(r.props.editable).toBe(true);
  });

  it('says what is wrong in a line a model can act on', () => {
    const r = checkProps('chart', { kind: 'bar', labels: ['a', 'b'], series: [{ name: 's', values: [1] }] });
    expect(r).toEqual({ ok: false, error: expect.stringContaining('series.0.values: has 1 values for 2 labels') });
    expect(checkProps('nope', {})).toEqual({ ok: false, error: expect.stringContaining('Use one of: tasks, table') });
    expect(checkProps('chart', { kind: 'pie', labels: ['a'], series: [{ name: 'x', values: [1] }, { name: 'y', values: [2] }] }).ok).toBe(false);
  });

  // item 75: the window checks a card's props again before drawing it, and a built-in picture is a long `data:` URL
  it('takes a picture the computer built in, and still turns down an over-long address', () => {
    const built = `data:image/png;base64,${'A'.repeat(60_000)}`;
    expect(checkProps('cards', { items: [{ title: 'A', image: built }] }).ok).toBe(true);
    expect(checkProps('cards', { items: [{ title: 'A', image: `https://x.sa/${'a'.repeat(3000)}` }] }).ok).toBe(false);
    expect(checkProps('cards', { items: [{ title: 'A', image: `data:image/png;base64,${'A'.repeat(800_000)}` }] }).ok).toBe(false);
  });

  it('checks a match: both scores or neither, and a played one has a score', () => {
    const ok = checkProps('match', { home: { name: 'الصقور', score: 3, scorers: [{ name: 'سالم', minute: '12' }] }, away: { name: 'النخيل', score: 1 } });
    expect(ok.ok && ok.props.status).toBe('finished');
    expect(checkProps('match', { status: 'upcoming', home: { name: 'A' }, away: { name: 'B' }, date: 'Sat 21:00' }).ok).toBe(true);
    expect(checkProps('match', { home: { name: 'A', score: 2 }, away: { name: 'B' } })).toEqual({ ok: false, error: expect.stringContaining('away.score: give both sides a score, or neither') });
    expect(checkProps('match', { home: { name: 'A' }, away: { name: 'B' } })).toEqual({ ok: false, error: expect.stringContaining('a finished match needs both scores') });
    expect(checkProps('match', { status: 'live', home: { name: 'A', score: -1 }, away: { name: 'B', score: 0 } }).ok).toBe(false);
  });

  it('says a match and a sourced item in words, in the computer\'s language', () => {
    const m = checkProps('match', {
      competition: 'دوري المحترفين', home: { name: 'الصقور', score: 3, scorers: [{ name: 'سالم', minute: '12' }, { name: 'ماجد', minute: '45+2', note: 'ركلة جزاء' }] }, away: { name: 'النخيل', score: 1 },
      date: '8 ديسمبر 2026', venue: 'الرياض', source: 'الموقع الرسمي', url: 'https://league.example/m/1', unconfirmed: true,
    });
    if (!m.ok) throw new Error(m.error);
    expect(componentText('match', m.props, { lang: 'ar' })).toBe([
      'دوري المحترفين · انتهت', '**الصقور 3 – 1 النخيل**', "- الصقور: سالم 12', ماجد 45+2' (ركلة جزاء)", '8 ديسمبر 2026 · الرياض', 'المصدر: الموقع الرسمي (غير مؤكد)', 'https://league.example/m/1',
    ].join('\n'));
    const live = checkProps('match', { status: 'live', minute: '67', home: { name: 'A', score: 0 }, away: { name: 'B', score: 0 } });
    expect(live.ok && componentText('match', live.props)).toBe("Live 67'\n**A 0 – 0 B**");
    const c = checkProps('cards', { items: [{ title: 'Signing agreed', source: 'BBC Sport', date: '9 Dec 2026', unconfirmed: true, url: 'https://bbc.example/a' }] });
    expect(c.ok && componentText('cards', c.props)).toBe('- **Signing agreed**\n  Source: BBC Sport · 9 Dec 2026 · (Unconfirmed)\n  https://bbc.example/a');
  });

  it('keeps ids unique', () => {
    const r = checkProps('cards', { items: [{ id: 'a', title: 'A' }, { id: 'a', title: 'B' }] });
    expect(r.ok && (r.props.items as { id: string }[]).map((x) => x.id)).toEqual(['a', 'a-2']);
  });

  it('checks a declarative layout: a root, children that exist, no loops, buttons with actions', () => {
    const ok = checkProps('ui', {
      components: [
        { id: 'root', component: 'Column', children: ['t', 'b'] },
        { id: 't', component: 'Text', text: 'Hi' },
        { id: 'b', component: 'Button', child: 'bl', action: { event: { name: 'go' } } },
        { id: 'bl', component: 'Text', text: 'Go' },
      ],
    });
    expect(ok.ok).toBe(true);
    expect(surfaceIssues([{ id: 'x', component: 'Text' }])).toContain('one component must have the id "root"');
    expect(surfaceIssues([{ id: 'root', component: 'Column', children: ['a'] }, { id: 'a', component: 'Column', children: ['root'] }]).join()).toContain('loops');
    expect(surfaceIssues([{ id: 'root', component: 'Button', child: 'missing' }]).join()).toContain('names a child "missing"');
    const bad = checkProps('ui', { components: [{ id: 'user-card', component: 'Text' }] });
    expect(bad.ok).toBe(false);
  });
});

describe('applyOps', () => {
  const props = { title: 'T', items: [{ id: 'milk', text: 'Milk', done: false }, { id: 'eggs', text: 'Eggs', done: false }] };
  it('sets by id, appends and removes', () => {
    const out = applyOps(props, [
      { op: 'set', path: '/items/@milk/done', value: true },
      { op: 'append', path: '/items', value: { id: 'tea', text: 'Tea' } },
      { op: 'remove', path: '/items/@eggs' },
      { op: 'set', path: 'title', value: 'Shopping' },
    ]);
    expect(out).toEqual({ title: 'Shopping', items: [{ id: 'milk', text: 'Milk', done: true }, { id: 'tea', text: 'Tea' }] });
    expect(props.items[0]!.done).toBe(false);
  });

  it('fails with the op that failed', () => {
    expect(() => applyOps(props, [{ op: 'set', path: '/items/@nope/done', value: true }])).toThrow('ops[0] (set /items/@nope/done): no item with id "nope"');
    expect(() => applyOps(props, [{ op: 'append', path: '/title', value: 1 }])).toThrow('append needs a list');
  });

  it('merges into an object and makes missing paths', () => {
    expect(applyOps({ dataModel: { a: 1 } }, [{ op: 'merge', path: '/dataModel', value: { b: 2 } }, { op: 'set', path: '/dataModel/x/y', value: 3 }]))
      .toEqual({ dataModel: { a: 1, b: 2, x: { y: 3 } } });
  });
});

describe('applyEvent', () => {
  const tasks = { id: 'cmp_1', kind: 'tasks', title: 'Groceries', props: { items: [{ id: '1', text: 'Milk', done: false }], editable: true } };
  it('ticks, adds and removes, with a note for the bot', () => {
    const t = applyEvent(tasks, { type: 'toggle', item: '1', done: true });
    expect((t.props.items as { done: boolean }[])[0]!.done).toBe(true);
    expect(t.note).toBe('ticked “Milk”');
    const a = applyEvent(tasks, { type: 'add', text: 'Eggs' });
    expect((a.props.items as unknown[]).at(-1)).toEqual({ id: 'u2', text: 'Eggs', done: false });
    expect(applyEvent(tasks, { type: 'remove', item: '1' }).props.items).toEqual([]);
  });

  it('refuses edits on a read-only list and on other kinds', () => {
    expect(() => applyEvent({ ...tasks, props: { ...tasks.props, editable: false } }, { type: 'toggle', item: '1', done: true })).toThrow('read-only');
    expect(() => applyEvent({ id: 'c', kind: 'table', props: {} }, { type: 'add', text: 'x' })).toThrow();
  });

  it('turns an item button into a message that names it', () => {
    const cards = { id: 'cmp_2', kind: 'cards', title: 'Flights', props: { items: [{ id: 'sv1', title: 'SV 1020 RUH → JED', actions: [{ id: 'book', label: 'Book' }] }] } };
    const out = applyEvent(cards, { type: 'action', action: 'book', item: 'sv1' });
    expect(out.send?.text).toBe('Book · SV 1020 RUH → JED');
    expect(out.send?.preface).toContain('action "book"');
    expect(out.send?.preface).toContain('(item sv1)');
    expect(out.pick).toEqual({ action: 'book', item: 'sv1' });
    expect(() => applyEvent(cards, { type: 'action', action: 'steal', item: 'sv1' })).toThrow('No button');
  });

  it('writes a declarative card\'s inputs to its data model and sends its events with context', () => {
    const ui = { id: 'cmp_3', kind: 'ui', props: { components: [], dataModel: { contact: {} }, sendDataModel: true } };
    const typed = applyEvent(ui, { type: 'input', path: '/contact/email', value: 'a@b.sa' });
    expect(typed.props.dataModel).toEqual({ contact: { email: 'a@b.sa' } });
    const sent = applyEvent({ ...ui, props: typed.props }, { type: 'action', action: 'submit', context: { email: 'a@b.sa' }, label: 'Send' });
    expect(sent.send?.text).toBe('Send');
    expect(sent.send?.preface).toContain('"email":"a@b.sa"');
    expect(sent.send?.preface).toContain("The card's data model now");
  });
});

describe('A2UI values', () => {
  const model = { user: { name: 'Sara' }, items: [{ n: 'a' }, { n: 'b' }], total: 1234.5 };
  it('reads @path, relative paths in a template, and calls', () => {
    expect(evalValue({ '@path': '/user/name' }, model)).toBe('Sara');
    expect(evalValue({ '@path': 'n' }, model, '/items/1')).toBe('b');
    expect(evalValue({ '@call': 'formatString', args: { value: 'Hi ${/user/name}' } }, model)).toBe('Hi Sara');
    expect(evalValue({ '@call': 'formatNumber', args: { value: { '@path': '/total' }, decimals: 1 } }, model, '', 'en')).toBe('1,234.5');
    expect(evalValue({ '@call': 'not', args: { value: true } }, model)).toBe(false);
  });

  it('resolves a button event\'s context when pressed, and opens only web links', () => {
    expect(buttonAction({ event: { name: 'save', context: { who: { '@path': '/user/name' } } } }, model)).toEqual({ kind: 'event', name: 'save', context: { who: 'Sara' } });
    expect(buttonAction({ functionCall: { call: 'openUrl', args: { url: 'https://labib.sa' } } }, model)).toEqual({ kind: 'openUrl', url: 'https://labib.sa' });
    expect(buttonAction({ functionCall: { call: 'openUrl', args: { url: 'javascript:alert(1)' } } }, model)).toEqual({ kind: 'none' });
  });

  it('sets values at pointers, making the way and removing with null', () => {
    expect(setAt({}, '/a/0/b', 1)).toEqual({ a: [{ b: 1 }] });
    expect(setAt({ a: 1, b: 2 }, '/a', null)).toEqual({ b: 2 });
  });
});

describe('componentText', () => {
  it('writes each kind in words', () => {
    expect(componentText('tasks', { title: 'Today', items: [{ id: '1', text: 'Call Ali', done: true }] })).toBe('**Today**\n- [x] Call Ali');
    expect(componentText('table', { columns: [{ key: 'a', label: 'A' }], rows: [{ a: 'x|y' }], highlight: [0] })).toContain('| ★ x\\|y |');
    expect(componentText('cards', { items: [{ title: 'Hotel', price: '500 SAR', actions: [{ id: 'b', label: 'Book' }] }] })).toContain('[Book]');
    expect(componentText('x', {}, { status: 'loading', message: 'Searching…', title: 'Flights' })).toBe('**Flights**\n⏳ Searching…');
  });

  it('adds an invoice up', () => {
    expect(invoiceTotals({ lines: [{ description: 'a', qty: 2, unitPrice: 100 }], discount: 20, taxRate: 15 })).toEqual({ subtotal: 200, discount: 20, tax: 27, total: 207 });
    expect(componentText('invoice', { currency: 'SAR', lines: [{ description: 'Design', qty: 1, unitPrice: 1000 }], taxRate: 15 })).toContain('**Total: 1150.00 SAR**');
  });

  it('says its own words in Arabic on an Arabic computer (the card\'s content stays the bot\'s)', () => {
    expect(componentText('x', {}, { status: 'loading', lang: 'ar' })).toBe('⏳ يجري العمل عليها…');
    expect(componentText('x', {}, { status: 'error', title: 'رحلات', lang: 'ar' })).toBe('**رحلات**\n⚠️ تعذّر ملء هذه البطاقة.');
    expect(componentText('tasks', { items: [] }, { lang: 'ar' })).toBe('_(فارغة)_');
    const inv = componentText('invoice', { currency: 'SAR', number: '7', lines: [{ description: 'تصميم', qty: 1, unitPrice: 1000 }], taxRate: 15 }, { lang: 'ar' });
    expect(inv).toContain('رقم 7');
    expect(inv).toContain('| البند | الكمية | السعر | المبلغ |');
    expect(inv).toContain('الضريبة (15%): 150.00 SAR');
    expect(inv).toContain('**الإجمالي: 1150.00 SAR**');
    expect(inv).not.toMatch(/Total|Item|Tax/);
    expect(cardPart({ id: 'c1', kind: 'tasks', status: 'ready', props: { items: [] }, rev: 1 }, 'ar').text).toBe('_(فارغة)_');
    expect(cardLangOf('ar-SA')).toBe('ar');
    expect(cardLangOf('en-US')).toBe('en');
    expect(cardLangOf(undefined)).toBe('en');
  });

  it('reads a declarative card in order with its values', () => {
    const t = componentText('ui', {
      components: [
        { id: 'root', component: 'Column', children: ['h', 'f', 'c', 'b'] },
        { id: 'h', component: 'Text', text: 'Contact us' },
        { id: 'f', component: 'TextField', label: 'Email', value: { '@path': '/email' } },
        { id: 'c', component: 'CheckBox', label: 'Subscribe', value: { '@path': '/sub' } },
        { id: 'b', component: 'Button', child: 'bl', action: { event: { name: 'send' } } },
        { id: 'bl', component: 'Text', text: 'Send' },
      ],
      dataModel: { email: 'a@b.sa', sub: true },
    });
    expect(t).toBe('Contact us\nEmail: a@b.sa\n☑ Subscribe\n[Send]');
  });
});

describe('first screens to choose one of', () => {
  const item = (piece: string) => ({ piece, title: `The ${piece}`, why: 'What it shows', line: 'Hind is with Dr. Reem now', names: ['Reem', 'Sami', 'Hala'] });
  const card = () => {
    const c = checkProps('screens', { items: [item('day'), item('building'), item('list')] });
    if (!c.ok) throw new Error(c.error);
    return { id: 'c1', kind: 'screens', props: c.props };
  };

  it('takes ideas that differ in their main piece, and turns down the same one twice', () => {
    expect(card().props.items).toMatchObject([{ id: '1' }, { id: '2' }, { id: '3' }]);
    expect(checkProps('screens', { items: [item('day'), item('day'), item('list')] })).toMatchObject({ ok: false, error: expect.stringContaining('different main piece') as string });
    expect(checkProps('screens', { items: [item('day')] }).ok).toBe(false);
    expect(checkProps('screens', { items: [item('day'), item('map')] }).ok).toBe(false);
  });

  it('tells the agent which one was chosen, or that the choice is its own, in the user’s words', () => {
    const one = applyEvent(card(), { type: 'action', action: 'choose', item: '2', userMessage: 'أريد «الغرف»' });
    expect(one.send?.text).toBe('أريد «الغرف»');
    expect(one.send?.preface).toContain('“The building” (item 2)');
    expect(one.pick).toEqual({ action: 'choose', item: '2' });
    expect(applyEvent(card(), { type: 'action', action: 'any', userMessage: 'Choose the best one' }).pick).toEqual({ action: 'any' });
    expect(() => applyEvent(card(), { type: 'action', action: 'choose' })).toThrow();
    expect(() => applyEvent(card(), { type: 'action', action: 'choose', item: '9' })).toThrow();
    expect(() => applyEvent(card(), { type: 'action', action: 'delete' })).toThrow();
  });

  it('reads as a numbered list where cards are not drawn', () => {
    const text = componentText('screens', card().props, { lang: 'ar' });
    expect(text).toContain('2. **The building**: What it shows');
    expect(text).toContain('اكتب رقم الشاشة');
  });
});
