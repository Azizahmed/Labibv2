/**
 * What the backend answers when a plan's or a computer's buttons can't do what was asked, in Arabic: it sends English alone. The English
 * is the backend's own (labib/server billing.ts, leaving.ts) and the Arabic the apps' (labib/packages/ui, serverWords);
 * test/billingWords.test.ts holds both to them.
 */
import type { Lang } from './strings';

export const REFUSALS_AR: Record<string, string> = {
  'You already have a Labib Cloud plan. Change it from your account page.': 'لديك باقة سحابية. يمكن تغييرها من صفحة الحساب.',
  'Company plans aren’t open yet. Write to us, and we’ll tell you the day they open.': 'باقات الشركات لم تُفتح بعد. راسلنا لنخبرك يوم افتتاحها.',
  'There’s nothing to pay for this plan now.': 'لا يوجد مبلغ مستحق لهذه الباقة الآن.',
  'Your plan is free, so there’s nothing to pay or cancel. Write to support to change it.': 'الباقة مجانية، ولا يوجد ما يُدفع أو يُلغى. لتغييرها راسل الدعم.',
  'Settle the last payment first (Manage billing), then change the plan.': 'ادفع المبلغ المستحق أولا من إدارة الفوترة، ثم غيّر الباقة.',
  'You’re on that plan already.': 'هذه باقتك الحالية.',
  'That’s the plan and seats you have.': 'هذه باقة الفريق وعدد مقاعده الآن.',
  'No plan change is waiting.': 'لا يوجد تغيير للباقة قيد الانتظار.',
  'Your account is set to be deleted. Call that off first, from your account page.': 'يوجد طلب لحذف هذا الحساب. ألغِ الطلب أولا من صفحة الحساب.',
  'We’re waiting for the payment service to confirm your payment. Your plan changes by itself once it’s confirmed. We won’t charge your card again before we know.': 'بانتظار تأكيد خدمة الدفع. تتغير الباقة تلقائيا بعد التأكيد، ولن يُخصم مبلغ آخر من البطاقة قبل معرفة النتيجة.',
  'An earlier payment for this plan is still being confirmed. Try again a little later.': 'دفعة سابقة لهذه الباقة قيد التأكيد. أعد المحاولة بعد قليل.',
  'Your plan changed a moment ago. Check it, then try again.': 'تغيّرت الباقة قبل لحظة. راجعها ثم أعد المحاولة.',
  'We couldn’t reach the payment service, so nothing was charged and your plan is as it was. Try again in a little while.': 'تعذّر الوصول إلى خدمة الدفع. لم يُخصم أي مبلغ وبقيت الباقة كما هي. أعد المحاولة بعد قليل.',
  'We received your payment, but your plan had changed before it arrived. Write to support@labib.bot and we’ll refund it.': 'وصلت الدفعة بعد تغيّر الباقة. راسل الدعم على support@labib.bot لاسترجاع المبلغ.',
  'The card saved for this plan was declined, so nothing was charged and the plan is as it was. Check the card with your bank, then try again. You can pay with another card only if a renewal isn’t paid, or after the plan ends.': 'رُفضت البطاقة المحفوظة لهذه الباقة. لم يُخصم أي مبلغ وبقيت الباقة كما هي. راجع البنك ثم أعد المحاولة. ولا يمكن الدفع ببطاقة أخرى إلا إذا لم يُدفع التجديد، أو بعد انتهاء الباقة.',
  'There’s no saved card for this plan, so nothing was charged and the plan was not changed. You can pay with a card when the plan is due, and change it after that.': 'لا توجد بطاقة محفوظة لهذه الباقة. لم يُخصم أي مبلغ ولم تتغير الباقة. يمكن الدفع ببطاقة في موعد التجديد، ثم تغيير الباقة.',
};

/** the same for the computer's own buttons (start, update, recover, the saved copies) */
export const COMPUTER_AR: Record<string, string> = {
  'A fix is already running on your cloud computer. Wait for it to finish, then try again.': 'يجري إصلاح على كمبيوترك السحابي الآن. انتظر حتى ينتهي ثم أعد المحاولة.',
  'There’s no cloud computer on this account yet.': 'لا يوجد كمبيوتر سحابي في هذا الحساب.',
  'Your cloud computer is still being set up.': 'لا يزال كمبيوترك السحابي قيد الإعداد.',
  'Your payment is on hold; update your card from Manage billing.': 'دفعتك معلّقة، فحدّث بطاقتك من إدارة الفوترة.',
  'This computer is paused; contact support.': 'هذا الكمبيوتر موقوف مؤقتا، فتواصل مع الدعم.',
  'Your computer is being moved to another server. It comes back by itself in a few minutes, with everything on it.': 'يجري نقل الكمبيوتر السحابي إلى خادم آخر. يعود بعد دقائق بكل بياناته.',
  'Your cloud computer is already on the newest version ({v}). If it isn’t working, try Recover.': 'الكمبيوتر السحابي على أحدث إصدار ({v}). إذا كان لا يعمل فجرّب الاستعادة.',
};

/** and for buying photos */
export const PHOTOS_AR: Record<string, string> = { 'Photos can’t be made right now.': 'صنع الصور غير متاح الآن.' };

/** and for writing to support, changing the email and using a discount code */
export const SUPPORT_AR: Record<string, string> = {
  'That code doesn’t work. Check it, or it may have ended.': 'الكود لا يعمل. راجع كتابته، أو ربما انتهت مدته.',
  'That is your email already.': 'هذا بريد حسابك الحالي.',
  'That email belongs to another account.': 'هذا البريد لحساب آخر.',
  'This account runs Labib’s admin panel, so its email isn’t changed here.': 'هذا الحساب من حسابات لوحة لبيب، ولا يتغير بريده من هنا.',
  'This server can’t send a code. Write to support.': 'تعذّر إرسال الرمز. راسل الدعم.',
  'You sent many reports today. Try again tomorrow, or write to us by email.': 'أرسلت بلاغات كثيرة اليوم. أعد المحاولة غدا، أو راسلنا بالبريد.',
  'Too many requests. Wait a moment and try again.': 'محاولات كثيرة. انتظر قليلا ثم أعد المحاولة.',
  'That code isn’t right.': 'الرمز غير صحيح.',
  'That code has expired. Ask for a new one.': 'انتهت مدة الرمز. اطلب رمزا جديدا.',
  'Enter a valid email address.': 'اكتب بريدا إلكترونيا صحيحا.',
};

/** a refusal as the page says it: in Arabic where the line is known, else as it came */
export function refusalText(e: unknown, lang: Lang): string {
  const text = e instanceof Error ? e.message : String(e);
  if (lang !== 'ar') return text;
  const version = /\((\d+)\)/.exec(text)?.[1];
  const line = text.replace(/\(\d+\)/, '({v})');
  return REFUSALS_AR[text] ?? PHOTOS_AR[text] ?? SUPPORT_AR[text] ?? COMPUTER_AR[text] ?? COMPUTER_AR[line]?.replace('{v}', version ?? '') ?? text;
}
