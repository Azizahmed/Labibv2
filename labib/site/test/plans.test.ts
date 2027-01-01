// The pricing page's numbers are the server's (labib/server/src/plans.ts): this fails when either side changes alone.
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BEFORE, MAX_TEAM, MEMBER_MONTHLY_SAR, PERSONAL, VAT_PERCENT, WORK, YEARLY_MONTHS } from '../lib/plans';
import { STRINGS, t, tn } from '../lib/strings';

const src = readFileSync(join(import.meta.dirname, '..', '..', 'server', 'src', 'plans.ts'), 'utf8');
const halalas = (s: string) => Number(s.replace(/_/g, '')) / 100;

function serverPlan(id: string) {
  const m = new RegExp(`\\b${id}: \\{[^}]*shape: \\{ cpu: (\\d+), memory: (\\d+), disk: (\\d+) \\}, monthly: ([\\d_]+)[^}]*?(?:maxMembers: (\\d+))?\\s*\\}`).exec(src);
  assert.ok(m, `plans.ts has no plan ${id}`);
  const agents = new RegExp(`\\b${id}: \\{[^}]*shape: \\{[^}]*\\}[^}]*agentsAtOnce: (\\d+)`).exec(src);
  assert.ok(agents, `plans.ts has no agentsAtOnce for ${id}`);
  const voice = new RegExp(`\\b${id}: \\{[^}]*shape: \\{[^}]*\\}[^}]*voiceHoursMonthly: (\\d+)`).exec(src);
  assert.ok(voice, `plans.ts has no voiceHoursMonthly for ${id}`);
  const photos = new RegExp(`\\b${id}: \\{[^}]*shape: \\{[^}]*\\}[^}]*photosMonthly: (\\d+)`).exec(src);
  assert.ok(photos, `plans.ts has no photosMonthly for ${id}`);
  return { shape: { cpu: +m[1]!, memory: +m[2]!, disk: +m[3]! }, monthly: halalas(m[4]!), maxMembers: m[5] ? +m[5] : undefined, agents: +agents[1]!, voiceHours: +voice[1]!, photos: +photos[1]! };
}

test('personal plans match the server', () => {
  for (const p of PERSONAL) {
    const s = serverPlan(p.id);
    assert.equal(p.monthly, s.monthly, `${p.id} price`);
    assert.deepEqual(p.shape, s.shape, `${p.id} shape`);
    assert.equal(p.agents, s.agents, `${p.id} agents at the same time`);
    assert.equal(p.voiceHours, s.voiceHours, `${p.id} hours of voice a month`);
    assert.equal(p.photos, s.photos, `${p.id} photos a month`);
  }
});

test('team plans match the server', () => {
  for (const p of WORK) {
    const s = serverPlan(p.id);
    assert.equal(p.monthly, s.monthly, `${p.id} price`);
    assert.deepEqual(p.shape, s.shape, `${p.id} shape`);
    assert.equal(p.maxMembers, s.maxMembers, `${p.id} members`);
    assert.equal(p.photos, s.photos, `${p.id} photos a month`);
    assert.equal(p.agents, s.agents, `${p.id} agents at the same time`);
    assert.equal(p.voiceHours, s.voiceHours, `${p.id} hours of voice a month`);
  }
});

test('the plans say agents at the same time, as the owner approved: 2, 5, 11, 25; teams of 5, 15, 30 with 5, 11, 25', () => {
  assert.deepEqual(PERSONAL.map((p) => [p.id, p.monthly, p.agents]), [['starter', 89, 2], ['pro', 199, 5], ['max', 299, 11], ['ultra', 409, 25]]);
  assert.deepEqual(WORK.map((p) => [p.id, p.monthly, p.maxMembers, p.agents]), [['team', 199, 5, 5], ['business', 299, 15, 11], ['scale', 409, 30, 25]]);
  assert.equal(MEMBER_MONTHLY_SAR, 75);
  assert.equal(MAX_TEAM, 30);
  // Arabic counts agree with the noun: وكيلين، وكلاء، وكيلا
  assert.deepEqual(PERSONAL.map((p) => tn('ar', 'plan.agents', p.agents)), ['حتى وكيلين في الوقت نفسه', 'حتى 5 وكلاء في الوقت نفسه', 'حتى 11 وكيلا في الوقت نفسه', 'حتى 25 وكيلا في الوقت نفسه']);
  assert.deepEqual(PERSONAL.map((p) => tn('en', 'plan.agents', p.agents)), ['Up to 2 agents at the same time', 'Up to 5 agents at the same time', 'Up to 11 agents at the same time', 'Up to 25 agents at the same time']);
});

test('each paid plan says its hours of voice a month, as the owner decided: 2, 5, 10, 20 by price', () => {
  assert.deepEqual(PERSONAL.map((p) => [p.id, p.monthly, p.voiceHours]), [['starter', 89, 2], ['pro', 199, 5], ['max', 299, 10], ['ultra', 409, 20]]);
  assert.deepEqual(WORK.map((p) => [p.id, p.monthly, p.voiceHours]), [['team', 199, 5], ['business', 299, 10], ['scale', 409, 20]]);
  // Arabic counts agree with the noun: ساعتان، ساعات، ساعة
  assert.deepEqual(PERSONAL.map((p) => tn('ar', 'plan.voice', p.voiceHours)), ['ساعتان من المحادثة الصوتية شهريا', '5 ساعات من المحادثة الصوتية شهريا', '10 ساعات من المحادثة الصوتية شهريا', '20 ساعة من المحادثة الصوتية شهريا']);
  assert.deepEqual(PERSONAL.map((p) => tn('en', 'plan.voice', p.voiceHours)), ['2 hours of voice a month', '5 hours of voice a month', '10 hours of voice a month', '20 hours of voice a month']);
  assert.equal(tn('en', 'plan.voice', 1), '1 hour of voice a month');
});

test('each paid plan says its photos a month, as the owner decided: 100, 200, 400, 1000 by price', () => {
  assert.deepEqual(PERSONAL.map((p) => [p.id, p.photos]), [['starter', 100], ['pro', 200], ['max', 400], ['ultra', 1000]]);
  assert.deepEqual(WORK.map((p) => [p.id, p.photos]), [['team', 200], ['business', 400], ['scale', 1000]]);
  assert.deepEqual(PERSONAL.map((p) => tn('ar', 'plan.photos', p.photos)), ['100 صورة شهريا', '200 صورة شهريا', '400 صورة شهريا', '1,000 صورة شهريا']);
  assert.equal(tn('en', 'plan.photos', 200), '200 photos a month');
});

test('each paid plan builds on the one before it, and the company plans are named by size in Arabic', () => {
  assert.deepEqual(BEFORE, { starter: 'free', pro: 'starter', max: 'pro', ultra: 'max', team: null, business: 'team', scale: 'business' });
  assert.equal(t('en', 'plan.everything', { plan: t('en', 'plan.starter') }), 'Everything in Starter, plus');
  assert.equal(t('ar', 'plan.everything', { plan: t('ar', 'plan.max') }), 'كل ما في «متقدم»، ومعه');
  assert.deepEqual((['team', 'business', 'scale'] as const).map((id) => [t('en', `plan.${id}`), t('ar', `plan.${id}`)]), [['Team', 'شركة صغيرة'], ['Business', 'شركة متوسطة'], ['Scale', 'شركة كبيرة']]);
  assert.deepEqual([t('en', 'plan.ultra'), t('ar', 'plan.ultra')], ['Ultra', 'قصوى']);
});

test('no plan or price string names CPU, memory or cores, or promises "unlimited" or speed', () => {
  const SPEC = /vCPU|\bCPU\b|\bRAM\b|\bcores?\b|memory|unlimited|no limits?|never stop|fastest|in seconds|ذاكرة|أنوية|نواة|معالج|بلا حد|غير محدود|لا يتوقف/i;
  for (const [key, v] of Object.entries(STRINGS)) {
    if (!/^(plan|price|pricing|meta\.pricing)\./.test(key)) continue;
    assert.doesNotMatch(v.en, SPEC, `${key} (en)`);
    assert.doesNotMatch(v.ar, SPEC, `${key} (ar)`);
  }
});

test('member seat, VAT and the yearly price match the server', () => {
  assert.equal(MEMBER_MONTHLY_SAR, halalas(/MEMBER_MONTHLY_HALALAS = ([\d_]+)/.exec(src)![1]!));
  assert.equal(VAT_PERCENT / 100, Number(/VAT_RATE = ([\d.]+)/.exec(src)![1]));
  assert.match(src, new RegExp(`interval === 'yearly' \\? ${YEARLY_MONTHS} : 1`));
});
