/**
 * The words of the emails about a plan and its money (planNews.ts decides when, to whom, and that each goes once): a
 * renewal that wasn't paid, the pre-launch price ending, a plan paid for, a renewal cancelled, a refund, a card taken off a
 * team's plan, a free plan.
 * Someone whose language isn't known gets both, Arabic first. Never in them: a card's number, a token, or an id the
 * payment service knows.
 */
import type { CloudInterval, CloudPlanId } from '@appubot/protocol';
import type { KeptMessage } from '../adapters/messaging';
import { bodyText, mailDate as date, named, subjectLine, type MailBlock, type MailDoc, type MailLang, type MailPart } from '../adapters/messaging/template';
import { PLANS } from '../plans';
import { sha256hex } from '../util';

/** when a plan renews next and for how much; `noCard`: there is no saved card to charge then */
export interface NextRenewal { at: number; amount: number; noCard?: boolean }

export type PlanMailWhat =
  /** a renewal wasn't paid. `retryHours`: the saved card is tried again that often; null: there is no card to try */
  | { kind: 'failed'; plan: CloudPlanId; dueAt: number; amount: number; retryHours: number | null; stopsAt: number; keepDays: number }
  /** the pre-launch price ends with this month */
  | { kind: 'offer'; plan: CloudPlanId; from: number; to: number; at: number; noCard?: boolean }
  /** a plan was paid for at checkout */
  | {
    kind: 'started'; plan: CloudPlanId; interval: CloudInterval; amount: number; seats?: number;
    /** the amount only put the card on file: the plan's trial runs until then */
    trialEndsAt?: number;
    next?: NextRenewal;
    /** the pre-launch price: for this month alone, or until the plan's own price begins */
    offer?: 'thisMonth' | { regular: number; from: number };
  }
  | { kind: 'cancelled'; plan: CloudPlanId; endsAt: number; keepDays: number }
  | {
    kind: 'refund'; amount: number; paid: number; paidAt: number; of: 'checkout' | 'renewal' | 'upgrade' | 'voice_hour'; plan?: CloudPlanId;
    /** the plan goes on, and is charged then */
    next?: NextRenewal;
    /** all of what its period was paid with went back, so the plan ended; until when what it had is kept, when the reader can come back to it */
    ended?: { keptUntil?: number };
  }
  /** a card was taken off a team's plan, since its person doesn't manage the team any more: to them; `paidUntil` null: nothing is paid ahead */
  | { kind: 'cardOff'; yours: true; paidUntil: number | null }
  /** and to the admins: one of them has to pay. `stopsAt`: when the computer stops if nobody does; null: it is stopped */
  | { kind: 'cardOff'; yours: false; /** its person took it off, or isn't on the team any more; absent: an admin changed their place */ why?: 'own' | 'left'; plan: CloudPlanId; paidUntil: number | null; stopsAt: number | null }
  | { kind: 'free'; plan: CloudPlanId; until: number | null; keepDays: number; /** it took the place of a plan they paid for */ replacedPaid: boolean };

export interface PlanMailFacts {
  /** the same for the same news, however often it is asked for */
  key: string;
  to: string; locale: 'ar' | 'en' | null;
  /** a team's plan: its name */
  team?: string;
  /** the account page (a team's: the team's), where a renewal is cancelled and kept */
  account: string;
  /** Labib in the browser, where another card is paid with */
  app: string;
  support: string;
  what: PlanMailWhat;
}

/** money as the account page writes it, never cut in two at a line's end */
const sar = (halalas: number, l: MailLang): string => {
  const v = halalas / 100;
  const n = Number.isInteger(v) ? String(v) : v.toFixed(2);
  return l === 'ar' ? `${n}\u00a0ر.س` : `SAR\u00a0${n}`;
};
/** «60 يوما»، «7 أيام» */
const daysAr = (n: number): string => (n === 1 ? 'يوما واحدا' : n === 2 ? 'يومين' : n <= 10 ? `${n} أيام` : `${n} يوما`);
const daysEn = (n: number): string => `${n} day${n === 1 ? '' : 's'}`;
const link = (label: string, href: string): MailBlock => ({ link: { label, href } });
type Words = Omit<MailPart, 'lang'>;

function english(f: PlanMailFacts): Words {
  const w = f.what;
  const d = (at: number) => date(at, 'en');
  const m = (h: number) => sar(h, 'en');
  const team = f.team ? named(f.team) : null;
  const its = team ? 'the team’s' : 'your';
  const plan = (id: CloudPlanId) => (team ? `${team}’s ${PLANS[id].name} plan` : `your ${PLANS[id].name} plan`);
  const cap = (s: string) => s.replace(/^y/, 'Y');
  const account = link(team ? 'Open the team’s page' : 'Open your account', f.account);
  const page = team ? 'the team’s page' : 'your account page';
  switch (w.kind) {
    case 'failed': return {
      heading: `The payment for ${plan(w.plan)} didn’t go through`,
      blocks: [
        { p: `The plan was due to renew on ${d(w.dueAt)}, and ${w.retryHours ? `we couldn’t charge the saved card ${m(w.amount)} for it` : `there is no saved card we can charge ${m(w.amount)} for it`}.` },
        { p: `${w.retryHours ? `We’ll try the saved card again every ${w.retryHours} hours. If the payment still doesn’t go through` : 'If it isn’t paid'}, ${its} cloud computer stops on ${d(w.stopsAt)}. We keep ${its} agents and files for ${daysEn(w.keepDays)} after that, then delete them.` },
        { p: `${w.retryHours ? 'Check that the card has enough balance and hasn’t expired. ' : ''}${team ? `To pay with ${w.retryHours ? 'another' : 'a'} card, open the team’s page and choose Pay with a card. Only the team’s admins can do that.` : `To pay with ${w.retryHours ? 'another' : 'a'} card, open Labib, go to Settings › Billing and choose Update card.`}` },
        team ? account : link('Open Labib', f.app),
      ],
    };
    case 'offer': return {
      heading: `From ${d(w.at)}, ${plan(w.plan)} costs ${m(w.to)} a month`,
      blocks: [
        { p: `You pay ${m(w.from)} a month now, the pre-launch price. That price ends with your current month. ${w.noCard ? `From ${d(w.at)} the plan costs` : `On ${d(w.at)} the plan renews at`} ${m(w.to)} a month, VAT included.` },
        { p: w.noCard ? `There is no saved card for this plan now, so it can’t renew by itself. We’ll email you on ${d(w.at)} so you can pay for the next month.` : `To keep the plan, you don’t need to do anything. If you don’t want it to renew, cancel the renewal from ${page} before that day. Your cloud computer then works until ${d(w.at)}.` },
        account,
      ],
    };
    case 'started': {
      const every = w.interval === 'yearly' ? 'year' : 'month';
      return {
        heading: `${cap(plan(w.plan))} is active`,
        blocks: [
          { p: w.trialEndsAt
            ? `We received ${m(w.amount)} to save your card. The plan’s trial runs until ${d(w.trialEndsAt)}.`
            : `We received your payment of ${m(w.amount)}, VAT included, for a ${every}${w.seats ? ` with ${w.seats} members` : ''}.` },
          ...(w.next ? [{ p: [
            w.next.noCard ? `The payment service hasn’t confirmed yet that your card is saved. If it does, the plan renews on ${d(w.next.at)} for ${m(w.next.amount)}. If it doesn’t, we’ll email you that day so you can pay for the next ${every} with a card.`
              : w.trialEndsAt ? `If you don’t cancel before then, we charge ${m(w.next.amount)} on that day, and the plan renews every ${every}.` : `The plan renews on ${d(w.next.at)} for ${m(w.next.amount)}, and every ${every} after that until you cancel.`,
            ...(w.offer === 'thisMonth' ? ['The pre-launch price is for your first month only.'] : w.offer ? [`From ${d(w.offer.from)} the price is ${m(w.offer.regular)} a month.`] : []),
          ].join(' ') }] : []),
          { p: `You can cancel the renewal at any time from ${page}. The plan then works until the end of the period you’ve paid for.` },
          account,
        ],
      };
    }
    case 'cancelled': return {
      heading: `${cap(plan(w.plan))} won’t renew`,
      blocks: [
        { p: `The renewal is cancelled, and we won’t charge for this plan again. Everything works as it does now until ${d(w.endsAt)}.` },
        { p: `On that day ${its} cloud computer stops. We keep ${its} agents and files for ${daysEn(w.keepDays)} after that, then delete them. Until they are deleted, you can download them with Labib on your computer${team ? '' : ', or start the plan again'}.` },
        { p: `If you change your mind, choose Keep my plan on ${page} before ${d(w.endsAt)}.` },
        account,
      ],
    };
    case 'refund': {
      const whose = team ? `${team}’s plan` : 'your plan';
      const what = w.of === 'voice_hour' ? 'extra voice time' : w.of === 'renewal' ? `renewing ${whose}` : w.of === 'upgrade' ? `changing ${whose}` : w.plan ? plan(w.plan) : whose;
      return {
        heading: `We refunded ${m(w.amount)}`,
        blocks: [
          { p: w.amount === w.paid ? `This is the full payment you made on ${d(w.paidAt)} for ${what}.` : `This is part of the ${m(w.paid)} you paid on ${d(w.paidAt)} for ${what}.` },
          { p: 'The money goes back to the payment method you used. How long it takes to appear depends on your bank.' },
          ...(w.ended ? [{ p: `${cap(whose)} ended with this refund. ${team ? 'The team’s' : 'Your'} cloud computer stops, and we won’t charge your card for this plan again.` }] : []),
          ...(w.ended?.keptUntil ? [
            { p: `We keep ${its} agents and files until ${d(w.ended.keptUntil)}, then delete them. ${team ? `To start the plan again before then, open the team’s page and choose Start the plan again. Everything carries on where it was.` : 'To come back before then, open Labib, go to Settings › Billing and start your plan again. Everything carries on where it was.'} Until that day you can also download them with Labib on your computer.` },
            team ? account : link('Open Labib', f.app),
          ] : []),
          ...(w.next?.noCard ? [{ p: `${cap(whose)} is still active until ${d(w.next.at)}. There is no saved card for it now, so it can’t renew by itself. If you don’t want to keep it after that day, cancel the renewal from ${page}.` }, account]
            : w.next ? [{ p: `${cap(whose)} is still active and renews on ${d(w.next.at)} for ${m(w.next.amount)}. To stop that, cancel the renewal from ${page}.` }, account] : []),
        ],
      };
    }
    case 'cardOff': return w.yours ? {
      heading: `Your card no longer pays for ${team}’s plan`,
      blocks: [
        { p: 'An admin changed your access to the team, so we removed your card from its plan. We won’t charge it for this team again.' },
        ...(w.paidUntil ? [{ p: `The team keeps its plan until ${d(w.paidUntil)}, the end of the period that is paid for.` }] : []),
      ],
    } : {
      heading: `${plan(w.plan)} has no saved card`,
      blocks: [
        { p: w.why === 'own' ? 'The person whose card paid for the plan took it off. We won’t charge that card again.'
          : w.why === 'left' ? 'The plan was paid with the card of someone who is no longer on the team. We removed that card and won’t charge it again.'
            : 'The plan was paid with the card of an admin whose access to the team has changed. We removed that card and won’t charge it again.' },
        { p: w.paidUntil && w.stopsAt ? `The plan is paid until ${d(w.paidUntil)} and can’t renew by itself. To keep it, an admin has to pay with a card from that day on: open the team’s page and choose Pay with a card. If nobody pays, the team’s cloud computer stops on ${d(w.stopsAt)}.`
          : w.stopsAt ? `The payment for the plan is due. An admin has to pay with a card before ${d(w.stopsAt)}: open the team’s page and choose Pay with a card. If nobody pays, the team’s cloud computer stops that day.`
            : 'The payment for the plan is due and the team’s cloud computer is stopped. To start it again, an admin has to open the team’s page and choose Pay with a card.' },
        account,
      ],
    };
    case 'free': return {
      heading: `You have a free ${PLANS[w.plan].name} plan`,
      blocks: [
        { p: `We gave you Labib’s ${PLANS[w.plan].name} plan for free, with a cloud computer of your own. There is nothing to pay, and you don’t need to add a card.` },
        ...(w.replacedPaid ? [{ p: 'It replaces the plan you were paying for, and we won’t charge your card for that plan again.' }] : []),
        { p: w.until === null ? 'We haven’t set an end date.' : `It runs until ${d(w.until)} and doesn’t renew. The cloud computer then stops. We keep your agents and files for ${daysEn(w.keepDays)} after that, then delete them.` },
        { p: 'To use it, sign in to Labib with this email.' },
        account,
      ],
    };
  }
}

function arabic(f: PlanMailFacts): Words {
  const w = f.what;
  const d = (at: number) => date(at, 'ar');
  const m = (h: number) => sar(h, 'ar');
  const team = f.team ? `«${named(f.team)}»` : null;
  const name = (id: CloudPlanId) => `«${PLANS[id].nameAr}»`;
  /** whose plan it is: by its own name for a person's, by the team's for a team's */
  const plan = (id: CloudPlanId) => (team ? `باقة ${team}` : `باقتك ${name(id)}`);
  const computer = team ? 'كمبيوتر الفريق السحابي' : 'كمبيوترك السحابي';
  const things = team ? 'وكلاء الفريق وملفاته' : 'وكلاءك وملفاتك';
  const account = link(team ? 'افتح صفحة الفريق' : 'افتح حسابك', f.account);
  const page = team ? 'صفحة الفريق' : 'صفحة حسابك';
  switch (w.kind) {
    case 'failed': return {
      heading: `لم تنجح دفعة ${plan(w.plan)}`,
      blocks: [
        { p: `كان موعد تجديد الباقة ${d(w.dueAt)}، ${w.retryHours ? `ولم نستطع خصم ${m(w.amount)} من البطاقة المحفوظة` : `ولا توجد بطاقة محفوظة نخصم منها ${m(w.amount)}`}.` },
        { p: `${w.retryHours ? `سنعيد المحاولة على البطاقة المحفوظة كل ${w.retryHours} ساعة. إذا لم تنجح` : 'إذا لم تُدفع'} فسيتوقف ${computer} في ${d(w.stopsAt)}. نحفظ ${things} بعد ذلك ${daysAr(w.keepDays)} ثم نحذفها.` },
        { p: `${w.retryHours ? 'تأكد أن رصيد البطاقة يكفي وأن صلاحيتها لم تنته. ' : ''}${team ? `للدفع ببطاقة${w.retryHours ? ' أخرى' : ''} افتح صفحة الفريق واختر «ادفع ببطاقة». هذا متاح لمديري الفريق فقط.` : `للدفع ببطاقة${w.retryHours ? ' أخرى' : ''} افتح لبيب واذهب إلى الإعدادات › الفوترة واختر «حدّث البطاقة».`}` },
        team ? account : link('افتح لبيب', f.app),
      ],
    };
    case 'offer': return {
      heading: `يصبح سعر ${plan(w.plan)} ${m(w.to)} شهريا من ${d(w.at)}`,
      blocks: [
        { p: `تدفع الآن ${m(w.from)} شهريا، وهو سعر ما قبل الإطلاق. ينتهي هذا السعر بنهاية شهرك الحالي، ${w.noCard ? `ويصبح سعر باقتك من ${d(w.at)}` : `وتتجدد باقتك في ${d(w.at)} بسعر`} ${m(w.to)} شهريا شاملا ضريبة القيمة المضافة.` },
        { p: w.noCard ? `لا توجد الآن بطاقة محفوظة لهذه الباقة، فلا يمكن أن تتجدد تلقائيا. سنراسلك في ${d(w.at)} لتدفع مقابل الشهر التالي.` : `إذا أردت الاستمرار فلا يلزمك فعل شيء. وإذا لم ترد التجديد فألغه من ${page} قبل ذلك اليوم، ويعمل ${computer} حتى ${d(w.at)}.` },
        account,
      ],
    };
    case 'started': {
      const yearly = w.interval === 'yearly';
      return {
        heading: team ? `باقة ${team} فعّالة الآن` : `باقتك ${name(w.plan)} فعّالة الآن`,
        blocks: [
          { p: w.trialEndsAt
            ? `وصلنا مبلغ ${m(w.amount)} لحفظ بطاقتك. تستمر الفترة التجريبية للباقة حتى ${d(w.trialEndsAt)}.`
            : `وصلتنا دفعتك بمبلغ ${m(w.amount)} شاملا ضريبة القيمة المضافة، مقابل ${yearly ? 'سنة' : 'شهر'} من باقة ${name(w.plan)}${w.seats ? `، وعدد الأعضاء ${w.seats}` : ''}.` },
          ...(w.next ? [{ p: [
            w.next.noCard ? `لم تؤكد خدمة الدفع حفظ بطاقتك حتى الآن. إذا أكدته فستتجدد الباقة في ${d(w.next.at)} بمبلغ ${m(w.next.amount)}. وإذا لم تؤكده فسنراسلك في ذلك اليوم لتدفع مقابل ${yearly ? 'السنة التالية' : 'الشهر التالي'} ببطاقة.`
              : w.trialEndsAt ? `إذا لم تلغ التجديد قبل ذلك اليوم فسنخصم فيه ${m(w.next.amount)}، ثم تتجدد الباقة كل ${yearly ? 'سنة' : 'شهر'}.` : `تتجدد الباقة في ${d(w.next.at)} بمبلغ ${m(w.next.amount)}، ثم كل ${yearly ? 'سنة' : 'شهر'} حتى تلغي التجديد.`,
            ...(w.offer === 'thisMonth' ? ['سعر ما قبل الإطلاق لشهرك الأول فقط.'] : w.offer ? [`ومن ${d(w.offer.from)} يصبح السعر ${m(w.offer.regular)} شهريا.`] : []),
          ].join(' ') }] : []),
          { p: `يمكنك إلغاء التجديد متى شئت من ${page}، وتعمل الباقة بعدها حتى نهاية المدة التي دفعتها.` },
          account,
        ],
      };
    }
    case 'cancelled': return {
      heading: `لن تتجدد ${plan(w.plan)}`,
      blocks: [
        { p: `أُلغي التجديد، ولن نخصم شيئا لهذه الباقة بعد الآن. يعمل كل شيء كما هو حتى ${d(w.endsAt)}.` },
        { p: `في ذلك اليوم يتوقف ${computer}. نحفظ ${things} بعده ${daysAr(w.keepDays)} ثم نحذفها، ويمكنك قبل حذفها أن تنزّلها من لبيب على كمبيوترك${team ? '' : '، أو تشغّل الباقة من جديد'}.` },
        { p: `إذا غيّرت رأيك فاختر «أبق الباقة» في ${page} قبل ${d(w.endsAt)}.` },
        account,
      ],
    };
    case 'refund': {
      const whose = team ? `باقة ${team}` : 'باقتك';
      const what = w.of === 'voice_hour' ? 'وقت إضافي للمحادثة الصوتية' : w.of === 'renewal' ? `تجديد ${whose}` : w.of === 'upgrade' ? `تغيير ${whose}` : w.plan ? plan(w.plan) : whose;
      return {
        heading: `أعدنا إليك ${m(w.amount)}`,
        blocks: [
          { p: w.amount === w.paid ? `هذا كامل المبلغ الذي دفعته في ${d(w.paidAt)} مقابل ${what}.` : `هذا جزء من ${m(w.paid)} دفعتها في ${d(w.paidAt)} مقابل ${what}.` },
          { p: 'يعود المبلغ إلى وسيلة الدفع نفسها، ومدة ظهوره في حسابك تعتمد على بنكك.' },
          ...(w.ended ? [{ p: `انتهت ${whose} مع إعادة هذا المبلغ. يتوقف ${computer}، ولن نخصم من بطاقتك لهذه الباقة بعد الآن.` }] : []),
          ...(w.ended?.keptUntil ? [
            { p: `نحفظ ${things} حتى ${d(w.ended.keptUntil)} ثم نحذفها. ${team ? `لتشغيل الباقة من جديد قبل ذلك افتح صفحة الفريق واختر «شغّل الباقة من جديد»، فيكمل كل شيء من حيث توقف.` : 'للعودة قبل ذلك افتح لبيب واذهب إلى الإعدادات › الفوترة وشغّل باقتك من جديد، فيكمل كل شيء من حيث توقف.'} ويمكنك أيضا حتى ذلك اليوم أن تنزّلها من لبيب على كمبيوترك.` },
            team ? account : link('افتح لبيب', f.app),
          ] : []),
          ...(w.next?.noCard ? [{ p: `ما زالت ${whose} فعّالة حتى ${d(w.next.at)}. لا توجد لها الآن بطاقة محفوظة، فلا يمكن أن تتجدد تلقائيا. إذا لم ترد الاستمرار بعد ذلك اليوم فألغ التجديد من ${page}.` }, account]
            : w.next ? [{ p: `ما زالت ${whose} فعّالة، وتتجدد في ${d(w.next.at)} بمبلغ ${m(w.next.amount)}. لإيقاف ذلك ألغ التجديد من ${page}.` }, account] : []),
        ],
      };
    }
    case 'cardOff': return w.yours ? {
      heading: `لن نخصم من بطاقتك لباقة ${team} بعد الآن`,
      blocks: [
        { p: 'غيّر أحد المديرين صلاحياتك في الفريق، فأزلنا بطاقتك من باقته. لن نخصم منها لهذا الفريق بعد الآن.' },
        ...(w.paidUntil ? [{ p: `تبقى باقة الفريق فعّالة حتى ${d(w.paidUntil)}، وهو نهاية المدة المدفوعة.` }] : []),
      ],
    } : {
      heading: `لا توجد بطاقة محفوظة لباقة ${team}`,
      blocks: [
        { p: w.why === 'own' ? 'كانت الباقة تُدفع ببطاقة أزالها صاحبها، ولن نخصم منها بعد الآن.'
          : w.why === 'left' ? 'كانت الباقة تُدفع ببطاقة شخص لم يعد في الفريق. أزلنا بطاقته ولن نخصم منها بعد الآن.'
            : 'كانت الباقة تُدفع ببطاقة أحد المديرين، ثم تغيّرت صلاحياته في الفريق. أزلنا بطاقته ولن نخصم منها بعد الآن.' },
        { p: w.paidUntil && w.stopsAt ? `الباقة مدفوعة حتى ${d(w.paidUntil)} ولا يمكن أن تتجدد تلقائيا. للاحتفاظ بها يجب أن يدفع أحد المديرين ببطاقة بدءا من ذلك اليوم: افتح صفحة الفريق واختر «ادفع ببطاقة». إذا لم يدفع أحد فسيتوقف كمبيوتر الفريق السحابي في ${d(w.stopsAt)}.`
          : w.stopsAt ? `حان موعد دفع الباقة. يجب أن يدفع أحد المديرين ببطاقة قبل ${d(w.stopsAt)}: افتح صفحة الفريق واختر «ادفع ببطاقة». إذا لم يدفع أحد فسيتوقف كمبيوتر الفريق السحابي في ذلك اليوم.`
            : 'حان موعد دفع الباقة، وكمبيوتر الفريق السحابي متوقف. لتشغيله من جديد يجب أن يفتح أحد المديرين صفحة الفريق ويختار «ادفع ببطاقة».' },
        account,
      ],
    };
    case 'free': return {
      heading: `لك باقة ${name(w.plan)} مجانا`,
      blocks: [
        { p: `أعطيناك باقة ${name(w.plan)} في لبيب مجانا، ومعها كمبيوتر سحابي خاص بك. لن تدفع شيئا ولا تحتاج إلى إضافة بطاقة.` },
        ...(w.replacedPaid ? [{ p: 'تحل هذه الباقة محل الباقة التي كنت تدفع لها، ولن نخصم من بطاقتك لتلك الباقة بعد الآن.' }] : []),
        { p: w.until === null ? 'لم نحدد لها تاريخ انتهاء.' : `تستمر حتى ${d(w.until)} ولا تتجدد، ثم يتوقف الكمبيوتر السحابي. نحفظ وكلاءك وملفاتك بعد ذلك ${daysAr(w.keepDays)} ثم نحذفها.` },
        { p: 'لاستخدامها سجّل الدخول إلى لبيب بهذا البريد.' },
        account,
      ],
    };
  }
}

function why(f: PlanMailFacts): Record<MailLang, string> {
  if (f.what.kind === 'free') return { ar: 'وصلتك هذه الرسالة لأن هذا البريد حصل على باقة مجانية من لبيب.', en: 'You got this because this email was given a free Labib plan.' };
  if (f.what.kind === 'refund') return { ar: 'وصلتك هذه الرسالة لأنك دفعت للبيب من قبل.', en: 'You got this because you made a payment to Labib.' };
  if (f.what.kind === 'cardOff' && f.what.yours) return { ar: 'وصلتك هذه الرسالة لأن بطاقتك كانت تدفع لباقة فريق في لبيب.', en: 'You got this because your card paid for a team’s plan on Labib.' };
  return f.team
    ? { ar: 'وصلتك هذه الرسالة لأنك تدفع لباقة فريق في لبيب أو تشرف عليه.', en: 'You got this because you pay for a team’s plan on Labib or manage the team.' }
    : { ar: 'وصلتك هذه الرسالة لأن لحسابك باقة في لبيب.', en: 'You got this because your Labib account has a plan.' };
}

export function planMail(f: PlanMailFacts): KeptMessage {
  const parts: MailPart[] = [];
  if (f.locale !== 'en') parts.push({ lang: 'ar', ...arabic(f) });
  if (f.locale !== 'ar') parts.push({ lang: 'en', ...english(f) });
  const doc: MailDoc = { parts, preview: (parts[0]!.blocks[0] as { p: string }).p, why: why(f) };
  // (the key goes to the email service: our order ids, which the payment service knows, can't be read out of it)
  const plain = (s: string): string => s.replaceAll('\u00a0', ' ');
  return { key: `plan-${f.what.kind}-${sha256hex(f.key).slice(0, 40)}`, to: f.to, locale: f.locale, subject: subjectLine(plain(parts.map((p) => p.heading).join(' | '))), text: plain(bodyText(doc)), doc };
}
