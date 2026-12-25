/**
 * What the backend answers when a plan's or a computer's buttons can't do what was asked, in Arabic: it sends English alone. The English
 * is the backend's own (labib/server billing.ts, leaving.ts) and the Arabic the apps' (labib/packages/ui, serverWords);
 * test/billingWords.test.ts holds both to them.
 */
import type { Lang } from './strings';

export const REFUSALS_AR: Record<string, string> = {
  'You already have a Labib Cloud plan. Change it from your account page.': 'لديك باقة في سحابة لبيب. يمكنك تغييرها من صفحة حسابك.',
  'There’s nothing to pay for this plan now.': 'لا يوجد مبلغ مستحق لهذه الباقة الآن.',
  'Your plan is free, so there’s nothing to pay or cancel. Write to support to change it.': 'باقتك مجانية، فلا يوجد ما تدفعه أو تلغيه. راسل الدعم إذا أردت تغييرها.',
  'Settle the last payment first (Manage billing), then change the plan.': 'ادفع المبلغ المستحق أولا من إدارة الفوترة، ثم غيّر الباقة.',
  'You’re on that plan already.': 'هذه باقتك الحالية.',
  'That’s the plan and seats you have.': 'هذه باقة الفريق وعدد مقاعده الآن.',
  'No plan change is waiting.': 'لا يوجد تغيير للباقة قيد الانتظار.',
  'Your account is set to be deleted. Call that off first, from your account page.': 'طلبت حذف حسابك. ألغ طلب الحذف أولا من صفحة حسابك.',
  'We’re waiting for the payment service to confirm your payment. Your plan changes by itself once it’s confirmed. We won’t charge your card again before we know.': 'ننتظر تأكيد دفعتك من خدمة الدفع. تتغير باقتك وحدها عند التأكيد، ولن نخصم من بطاقتك مرة أخرى قبل أن نعرف النتيجة.',
  'An earlier payment for this plan is still being confirmed. Try again a little later.': 'ما زلنا ننتظر تأكيد دفعة سابقة لهذه الباقة. حاول مجددا بعد قليل.',
  'Your plan changed a moment ago. Check it, then try again.': 'تغيرت باقتك قبل لحظة. راجعها ثم حاول مجددا.',
  'We couldn’t reach the payment service, so nothing was charged and your plan is as it was. Try again in a little while.': 'تعذر الوصول إلى خدمة الدفع، فلم نخصم شيئا وبقيت باقتك كما هي. حاول مجددا بعد قليل.',
  'We received your payment, but your plan had changed before it arrived. Write to support@labib.bot and we’ll refund it.': 'وصلتنا دفعتك، لكن باقتك كانت قد تغيرت قبل وصولها. راسلنا على support@labib.bot لنعيد إليك المبلغ.',
  'The card saved for this plan was declined, so nothing was charged and the plan is as it was. Check the card with your bank, then try again. You can pay with another card only if a renewal isn’t paid, or after the plan ends.': 'رُفضت البطاقة المحفوظة لهذه الباقة، فلم نخصم شيئا وبقيت الباقة كما هي. راجع البنك بشأن البطاقة ثم حاول مجددا. ولا يمكنك الدفع ببطاقة أخرى إلا إذا لم يُدفع التجديد، أو بعد انتهاء الباقة.',
  'There’s no saved card for this plan, so nothing was charged and the plan was not changed. You can pay with a card when the plan is due, and change it after that.': 'لا توجد بطاقة محفوظة لهذه الباقة، فلم نخصم شيئا ولم تتغير الباقة. يمكنك الدفع ببطاقة عند موعد تجديدها ثم تغييرها.',
};

/** the same for the computer's own buttons (start, update, recover, the saved copies) */
export const COMPUTER_AR: Record<string, string> = {
  'A fix is already running on your cloud computer. Wait for it to finish, then try again.': 'يجري إصلاح على كمبيوترك السحابي الآن. انتظر حتى ينتهي ثم حاول مجددا.',
  'There’s no cloud computer on this account yet.': 'لا يوجد كمبيوتر سحابي في هذا الحساب بعد.',
  'Your cloud computer is still being set up.': 'لا يزال كمبيوترك السحابي قيد الإعداد.',
  'Your payment is on hold; update your card from Manage billing.': 'دفعتك معلّقة، فحدّث بطاقتك من إدارة الفوترة.',
  'This computer is paused; contact support.': 'هذا الكمبيوتر موقوف مؤقتا، فتواصل مع الدعم.',
  'Your computer is being moved to another server. It comes back by itself in a few minutes, with everything on it.': 'يجري نقل كمبيوترك إلى خادم آخر. سيعود وحده بعد دقائق بكل ما فيه.',
  'Your cloud computer is already on the newest version ({v}). If it isn’t working, try Recover.': 'كمبيوترك السحابي على أحدث إصدار ({v}). إن كان لا يعمل فجرّب الاستعادة.',
};

/** a refusal as the page says it: in Arabic where the line is known, else as it came */
export function refusalText(e: unknown, lang: Lang): string {
  const text = e instanceof Error ? e.message : String(e);
  if (lang !== 'ar') return text;
  const version = /\((\d+)\)/.exec(text)?.[1];
  const line = text.replace(/\(\d+\)/, '({v})');
  return REFUSALS_AR[text] ?? COMPUTER_AR[text] ?? COMPUTER_AR[line]?.replace('{v}', version ?? '') ?? text;
}
