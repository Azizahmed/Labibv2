import type { CloudAccount, CloudAccountStatus } from '@appubot/protocol';
import type { MarkEyes } from '@labib/brand';
import { CODE_JS, GOOGLE_G, codeField, errorBox, esc, fill, js, layout, linkButton, mailLink, okBox, type Lang, type Shown } from './look';

/**
 * The pages a browser sees, in words: sign-in (Google, or a code sent to an email; there is no password and no separate
 * sign-up), the account page the billing portal link opens, where checkout returns to, the invite and join links, and what
 * went wrong. Arabic first when the browser asks for it, English otherwise (docs/PLAN.md: two languages). How they look
 * is look.ts; every value is escaped.
 */
export { esc, layout, type Lang, type Shown } from './look';

export function pickLang(acceptLanguage: string | null | undefined, q?: string | null): Lang {
  if (q === 'ar' || q === 'en') return q;
  return /^\s*ar/i.test(acceptLanguage ?? '') ? 'ar' : 'en';
}

const T = {
  title: { ar: 'لبيب', en: 'Labib' },
  webMissingTitle: { ar: 'نسخة الويب غير متاحة هنا', en: 'The web version isn’t available here' },
  webMissing: { ar: 'لبيب يعمل على كمبيوترك. نزّله لاستخدامه من هناك.', en: 'Labib runs on your computer. Download it to use it there.' },
  webDownload: { ar: 'تنزيل لبيب', en: 'Download Labib' },
  // Jadawel, opened with the person's Labib account
  jadawelTitle: { ar: 'إلى جداول', en: 'On to Jadawel' },
  emailMove: { ar: 'تأكيد البريد الجديد', en: 'Confirm your new email' },
  emailMoveText: { ar: 'سينتقل حساب لبيب إلى {email}، ويُستخدم هذا البريد لتسجيل الدخول من الآن. ستخرج من كل الأجهزة وتدخل من جديد.', en: 'Your Labib account moves to {email}, and you sign in with it from now on. You are signed out everywhere and sign in again.' },
  emailMoveGo: { ar: 'تأكيد ونقل الحساب', en: 'Confirm and move' },
  emailMoved: { ar: 'تم تغيير البريد', en: 'Your email was changed' },
  emailMovedText: { ar: 'سجّل الدخول ببريدك الجديد في لبيب وعلى كل جهاز.', en: 'Sign in with your new email in Labib and on each device.' },
  emailMovedGo: { ar: 'تسجيل الدخول', en: 'Sign in' },
  jadawelAsk: { ar: 'ربط لبيب بجداول', en: 'Connect Labib to Jadawel' },
  jadawelAskText: { ar: 'يبني وكلاؤك التطبيقات في جداول ويحفظونها هناك. نستخدم حسابك {email}، وننشئ لك حسابا في جداول إن لم يكن لديك واحد.', en: 'Your agents build apps in Jadawel and keep them there. We use your account {email}, and make you one in Jadawel if you have none.' },
  jadawelGo: { ar: 'ربط', en: 'Connect' },
  jadawelText: { ar: 'نفتح جداول بحسابك في لبيب.', en: 'Opening Jadawel with your Labib account.' },
  // the sign-in of an app an agent uses (Jadawel) came back
  appsBackTitle: { ar: 'خطوة أخيرة', en: 'One last step' },
  appsBack: { ar: 'عد إلى لبيب ليكتمل الربط. إذا لم يفتح لبيب تلقائيا فاضغط الزر.', en: 'Go back to Labib to finish connecting. If it doesn’t open by itself, press the button.' },
  appsNotTitle: { ar: 'لم يكتمل الربط', en: 'Not connected' },
  appsNot: { ar: 'أُلغي تسجيل الدخول أو انتهت مهلته. عد إلى لبيب وحاول مرة أخرى.', en: 'The sign-in was cancelled or ran out of time. Go back to Labib and try again.' },
  // sign-in
  signInTitle: { ar: 'تسجيل الدخول إلى لبيب', en: 'Sign in to Labib' },
  leadMail: { ar: 'يصل رمز الدخول إلى بريدك، ولا حاجة إلى كلمة مرور.', en: 'We’ll email you a sign-in code. No password needed.' },
  leadGoogle: { ar: 'الدخول بحساب Google أو برمز يصل إلى بريدك، ولا حاجة إلى كلمة مرور.', en: 'Sign in with Google, or with a code sent to your email. No password needed.' },
  leadGoogleOnly: { ar: 'الدخول بحساب Google، ولا حاجة إلى كلمة مرور.', en: 'Sign in with Google. No password needed.' },
  firstTime: { ar: 'يُنشأ الحساب الجديد تلقائيا عند أول دخول.', en: 'New here? We create your account the first time you sign in.' },
  google: { ar: 'المتابعة باستخدام Google', en: 'Continue with Google' },
  or: { ar: 'أو', en: 'or' },
  emailLabel: { ar: 'البريد الإلكتروني', en: 'Email' },
  sendCode: { ar: 'إرسال الرمز', en: 'Send code' },
  sending: { ar: 'يجري إرسال الرمز…', en: 'Sending the code…' },
  slow: { ar: 'يستغرق الإرسال وقتا أطول من المعتاد. أبقِ الصفحة مفتوحة.', en: 'This is taking longer than usual. Keep this page open.' },
  codeTitle: { ar: 'رمز الدخول', en: 'Enter the code' },
  codeSent: { ar: 'أُرسل إلى {email}، وصلاحيته 10 دقائق.', en: 'We sent it to {email}. It works for 10 minutes.' },
  codeLabel: { ar: 'رمز من 6 أرقام', en: 'The 6-digit code' },
  verify: { ar: 'دخول', en: 'Sign in' },
  checking: { ar: 'يجري التحقق من الرمز…', en: 'Checking the code…' },
  noCode: { ar: 'إذا لم يصل، فابحث في البريد غير المرغوب، وتأكد من صحة العنوان. وإذا تكرر ذلك فراسل الدعم: {support}', en: 'If it hasn’t arrived, look in your spam folder and check that the address is right. If it still doesn’t come, write to us: {support}' },
  resend: { ar: 'رمز جديد', en: 'Send a new code' },
  waitSeconds: { ar: '{what} بعد {n} ث', en: '{what} in {n} s' },
  waitMinutes: { ar: '{what} بعد {n} د', en: '{what} in {n} min' },
  resent: { ar: 'أُرسل رمز جديد. استخدم الأخير فقط.', en: 'We sent a new code. Use only the latest one.' },
  recent: { ar: 'الرمز الذي طلبته قبل لحظات ما زال صالحا. اكتبه هنا.', en: 'If you asked for a code a moment ago, it still works. Type it here.' },
  changeId: { ar: 'استخدام بريد آخر', en: 'Use another email' },
  done: { ar: 'تم تسجيل الدخول', en: 'You’re signed in' },
  doneApp: { ar: 'يجري فتح تطبيق لبيب. يمكنك إغلاق هذه الصفحة بعد أن يفتح.', en: 'We’re taking you back to the Labib app. You can close this page once it opens.' },
  doneWeb: { ar: 'يجري فتح الصفحة.', en: 'We’re opening your page now.' },
  openApp: { ar: 'فتح لبيب', en: 'Open Labib' },
  goOn: { ar: 'متابعة', en: 'Continue' },
  stoppedTitle: { ar: 'هذا الحساب موقوف', en: 'This account is suspended' },
  stopped: { ar: 'لمراجعة الحساب، راسل الدعم من بريد الحساب: {support}', en: 'Write to us from the account’s email and we’ll look at it with you: {support}' },
  noWay: { ar: 'تسجيل الدخول متوقف الآن. للمساعدة راسل الدعم: {support}', en: 'Signing in is off right now. Write to us and we’ll help: {support}' },
  noScript: { ar: 'تحتاج هذه الصفحة إلى JavaScript. فعّله في المتصفح ثم حدّث الصفحة.', en: 'This page needs JavaScript. Turn it on in your browser, then reload.' },
  badLinkTitle: { ar: 'هذا الرابط لا يعمل', en: 'This link doesn’t work' },
  badLink: { ar: 'قد يكون الرابط ناقصا أو انتهت صلاحيته. ارجع إلى لبيب وابدأ من جديد.', en: 'It may be incomplete or out of date. Go back to Labib and start again.' },
  // the account
  account: { ar: 'الحساب', en: 'Your account' },
  plan: { ar: 'الباقة', en: 'Plan' },
  price: { ar: 'السعر', en: 'Price' },
  priceFree: { ar: 'مجانا', en: 'Free' },
  priceMonth: { ar: '{amount} ر.س شهريا', en: 'SAR {amount} a month' },
  priceYear: { ar: '{amount} ر.س سنويا', en: 'SAR {amount} a year' },
  offer: { ar: 'عرض ما قبل الإطلاق', en: 'Pre-launch offer' },
  offerLeft: { ar: 'يبقى هذا السعر {months}، ثم {regular}.', en: 'This price holds for {months}, then {regular}.' },
  offerOnce: { ar: 'هذا السعر لشهر واحد فقط، ثم {regular}.', en: 'This price is for one month only, then {regular}.' },
  priceOnce: { ar: '{amount} ر.س لشهر واحد', en: 'SAR {amount} for one month' },
  offerKept: { ar: 'يبقى هذا السعر طوال مدة هذه الباقة.', en: 'This price holds for as long as you stay on this plan.' },
  renews: { ar: 'موعد التجديد', en: 'Renews on' },
  paidUntil: { ar: 'مدفوعة حتى', en: 'Paid until' },
  noCard: { ar: 'لا توجد بطاقة محفوظة لهذه الباقة، فلا يمكن أن تتجدد تلقائيا. تصلك رسالة في {date} للدفع ببطاقة من هذه الصفحة عن المدة التالية.', en: 'There’s no saved card for this plan, so it can’t renew by itself. We’ll email you on {date} so you can pay for the next period with a card from this page.' },
  payCard: { ar: 'الدفع ببطاقة', en: 'Pay with a card' },
  payTitle: { ar: 'صفحة الدفع', en: 'Payment page' },
  payGoing: { ar: 'يجري فتح صفحة الدفع.', en: 'We’re taking you to the payment page.' },
  payOpen: { ar: 'فتح صفحة الدفع', en: 'Open the payment page' },
  ends: { ar: 'تاريخ الانتهاء', en: 'Ends on' },
  none: { ar: 'الباقة الحالية مجانية، ويعمل لبيب على كمبيوترك. مع الاشتراك يستمر عمل الوكلاء بعد إيقافه.', en: 'You’re on free Labib, and it runs on your computer. Subscribe if you want your team to carry on while it’s off.' },
  noneTeam: { ar: 'لا توجد باقة لهذا الفريق الآن.', en: 'This team has no plan right now.' },
  seePlans: { ar: 'عرض الباقات', en: 'See the plans' },
  cancel: { ar: 'إلغاء التجديد', en: 'Cancel renewal' },
  keep: { ar: 'الإبقاء على الباقة', en: 'Keep my plan' },
  askTitle: { ar: 'إلغاء التجديد؟', en: 'Cancel renewal?' },
  askNote: { ar: 'تستمر الباقة والكمبيوتر السحابي حتى {date}، ولن يُخصم أي مبلغ بعدها.', en: 'You keep the plan and the cloud computer until {date}. You won’t be charged after that.' },
  // the same two, when a payment is owed: the card isn't tried again
  askNoteOwed: { ar: 'يتوقف الخصم من البطاقة الآن، وتستمر الباقة والكمبيوتر السحابي حتى {date}.', en: 'We stop trying your card now. You keep the plan and the cloud computer until {date}.' },
  cancelledOwed: { ar: 'أُلغي التجديد. لن يُخصم من البطاقة بعد الآن، وتستمر الباقة حتى التاريخ أدناه.', en: 'Renewal is cancelled. We won’t charge your card again, and everything works until the day below.' },
  askYes: { ar: 'إلغاء التجديد', en: 'Yes, cancel renewal' },
  cancelled: { ar: 'أُلغي التجديد. تستمر الباقة حتى نهاية المدة.', en: 'Renewal is cancelled. Everything works until the end of the period.' },
  // a team's plan paid with the card of the person reading, who may be no admin any more
  yourCard: { ar: 'تُدفع باقة هذا الفريق من بطاقتك.', en: 'Your card pays for this team’s plan.' },
  cardOff: { ar: 'إزالة بطاقتي', en: 'Take my card off' },
  cardKeep: { ar: 'الإبقاء على بطاقتي', en: 'Keep my card' },
  cardAsk: { ar: 'إزالة بطاقتك من هذه الباقة؟', en: 'Take your card off this plan?' },
  cardNote: { ar: 'لن يُخصم من بطاقتك لهذا الفريق مرة أخرى. الباقة مدفوعة حتى {date}، ولتستمر بعدها يلزم أن يدفع أحد المشرفين ببطاقة.', en: 'We won’t charge your card for this team again. The plan is paid until {date}. For it to go on after that, an admin has to pay with a card.' },
  cardNoteOwed: { ar: 'لن يُخصم من بطاقتك لهذا الفريق مرة أخرى. التجديد الأخير غير مدفوع، ولتستمر الباقة يلزم أن يدفعه أحد المشرفين ببطاقة.', en: 'We won’t charge your card for this team again. The last renewal isn’t paid. For the plan to go on, an admin has to pay it with a card.' },
  cardGone: { ar: 'أُزيلت بطاقتك، ولن يُخصم منها لهذا الفريق مرة أخرى.', en: 'Your card is off this plan. We won’t charge it for this team again.' },
  paysFor: { ar: 'الفرق المدفوعة من بطاقتك', en: 'Teams your card pays for' },
  // a team's plan that ended, for an admin
  endedKept: { ar: 'انتهت باقة هذا الفريق. يبقى الوكلاء والملفات محفوظين حتى {date}، ثم يُحذفون. تفعيل الباقة قبل ذلك يعيد العمل من حيث توقف.', en: 'This team’s plan has ended. We keep its agents and files until {date}, then delete them. Start the plan again before then and everything carries on where it was.' },
  endedGone: { ar: 'انتهت باقة هذا الفريق، ولم يعد له كمبيوتر سحابي. عند تفعيل الباقة يُجهّز كمبيوتر جديد.', en: 'This team’s plan has ended, and its cloud computer is gone. If you start the plan again, we’ll set up a new one.' },
  startAgain: { ar: 'تفعيل الباقة من جديد', en: 'Start the plan again' },
  // signing in with Google too
  googleTitle: { ar: 'الدخول بحساب Google', en: 'Sign in with Google' },
  googleWhy: { ar: 'بعد ربط حساب Google الذي بريده {email}، يمكن الدخول إلى لبيب دون رمز.', en: 'Connect the Google account with the address {email} to sign in to Labib without a code.' },
  googleYes: { ar: 'مربوط', en: 'Connected' },
  googleDone: { ar: 'تم ربط حساب Google', en: 'Google is connected' },
  googleDoneText: { ar: 'يمكنك الدخول إلى لبيب بحساب Google أو برمز يصل إلى بريدك.', en: 'You can now sign in to Labib with Google, or with a code sent to your email.' },
  googleNot: { ar: 'تعذّر ربط حساب Google', en: 'Google isn’t connected' },
  googleOther: { ar: 'بريد حساب Google هذا مختلف، ولم يتغير شيء. اختر حساب Google الذي بريده {email}', en: 'That Google account has another address, so nothing was changed. Choose the Google account with the address {email}' },
  googleTaken: { ar: 'حساب Google هذا مربوط بحساب آخر في لبيب، ولم يتغير شيء.', en: 'That Google account is connected to another Labib account, so nothing was changed.' },
  googleUnproved: { ar: 'بريد حساب Google هذا غير موثّق لدى Google، ولم يتغير شيء.', en: 'Google hasn’t verified that account’s email, so nothing was changed.' },
  googleStopped: { ar: 'لم يكتمل الربط. أعد المحاولة من صفحة الحساب.', en: 'Connecting Google didn’t finish. Try again from your account page.' },
  googleSignedOut: { ar: 'انتهى تسجيل الدخول قبل اكتمال الربط. سجّل الدخول ثم أعد المحاولة.', en: 'You were signed out before this finished. Sign in, then try again.' },
  signOut: { ar: 'تسجيل الخروج', en: 'Sign out' },
  emailRow: { ar: 'البريد', en: 'Email' },
  emailYes: { ar: 'مؤكَّد', en: 'Verified' },
  emailNo: { ar: 'غير مؤكَّد', en: 'Not verified' },
  verifyTitle: { ar: 'تأكيد البريد', en: 'Confirm your email' },
  verifyWhy: { ar: 'يصل رمز التأكيد إلى {email}. التأكيد مطلوب لاستلام دعوات الفرق والاشتراك.', en: 'We’ll send a code to {email}. Once it’s confirmed you get team invites and can subscribe.' },
  verifySent: { ar: 'أُرسل الرمز إلى {email}. اكتبه هنا. التأكيد مطلوب لاستلام دعوات الفرق والاشتراك.', en: 'We emailed a code to {email}. Type it here. Once it’s confirmed you get team invites and can subscribe.' },
  verifyOthers: { ar: 'عند التأكيد يُسجّل خروج الأجهزة الأخرى من هذا الحساب وتتوقف كلمة المرور القديمة. ويمكن الدخول منها من جديد برمز.', en: 'When you confirm, other devices are signed out of this account and its old password stops working. You can sign in on them again with a code.' },
  verifySend: { ar: 'إرسال الرمز', en: 'Send the code' },
  verifyGo: { ar: 'تأكيد البريد', en: 'Confirm email' },
  // after paying
  paidTitle: { ar: 'تم استلام الدفعة', en: 'Payment received' },
  paymentOk: { ar: 'يجري إعداد الكمبيوتر السحابي، ويستغرق بضع دقائق. تعود إلى لبيب بعد لحظات.', en: 'We’re setting up your cloud computer, which takes a few minutes. You’ll be back in Labib in a moment.' },
  paymentOkVoice: { ar: 'أُضيف وقت المحادثة الصوتية إلى الحساب. تعود إلى لبيب بعد لحظات.', en: 'The extra voice time is on your account. You’ll be back in Labib in a moment.' },
  paymentOkPhotos: { ar: 'أُضيفت الصور إلى الحساب. تعود إلى لبيب بعد لحظات.', en: 'The extra photos are on your account. You’ll be back in Labib in a moment.' },
  // paid, and what it was for can't be used by this person any more: all of it goes back
  backTitle: { ar: 'إعادة المبلغ', en: 'We’re refunding this payment' },
  paymentBack: { ar: 'لا يمكن استخدام هذه الدفعة، لأن الحساب أو الفريق تغيّر بعد فتح صفحة الدفع. سيُعاد المبلغ كاملا إلى وسيلة الدفع نفسها، ومدة ظهوره في حسابك تعتمد على البنك.', en: 'Your account or the team changed after the payment page was opened, so this payment can’t be used. We’re sending all of it back to the payment method you used. How long it takes to appear depends on your bank.' },
  // back from the payment page before the payment service has told us: it may be paid, and may not
  waitingTitle: { ar: 'تأكيد الدفعة', en: 'We’re confirming your payment' },
  waiting: { ar: 'بانتظار تأكيد خدمة الدفع. تبدأ الباقة تلقائيا بعد نجاح الدفعة، فلا تدفع مرة أخرى. إذا لم تبدأ خلال ساعة فراسل الدعم: {support}', en: 'We’re waiting for the payment service to confirm it. If the payment went through, your plan starts by itself, so don’t pay again. If it hasn’t started within an hour, write to us: {support}' },
  waitingVoice: { ar: 'بانتظار تأكيد خدمة الدفع. يُضاف وقت المحادثة الصوتية تلقائيا بعد نجاح الدفعة، فلا تدفع مرة أخرى. إذا لم يُضف خلال ساعة فراسل الدعم: {support}', en: 'We’re waiting for the payment service to confirm it. If the payment went through, the extra voice time is added by itself, so don’t pay again. If it isn’t there within an hour, write to us: {support}' },
  waitingPhotos: { ar: 'بانتظار تأكيد خدمة الدفع. تُضاف الصور تلقائيا بعد نجاح الدفعة، فلا تدفع مرة أخرى. إذا لم تُضف خلال ساعة فراسل الدعم: {support}', en: 'We’re waiting for the payment service to confirm it. If the payment went through, the photos are added by themselves, so don’t pay again. If they aren’t there within an hour, write to us: {support}' },
  unpaidTitle: { ar: 'لم تكتمل الدفعة', en: 'The payment didn’t go through' },
  paymentFail: { ar: 'لم يُخصم أي مبلغ. ارجع إلى لبيب وأعد المحاولة، أو استخدم بطاقة أخرى.', en: 'Nothing was charged. Go back to Labib and try again, or use another card.' },
  back: { ar: 'العودة إلى لبيب', en: 'Back to Labib' },
  // invites
  inviteTitle: { ar: 'دعوة للانضمام إلى فريق', en: 'You’re invited to a team' },
  inviteWhat: { ar: 'يشترك الأعضاء في الوكلاء والملفات في مساحة عمل واحدة.', en: 'You’ll share agents and files with its members in one workspace.' },
  inviteBy: { ar: '{who} يدعوك إلى الانضمام إلى {team}', en: '{who} invited you to join {team}' },
  inviteAs: { ar: 'تنضم بصفة {role}. الدعوة صالحة حتى {date}.', en: 'You join as {role}. The invitation is open until {date}.' },
  inviteAdmin: { ar: 'مشرف', en: 'an admin' },
  inviteMember: { ar: 'عضو', en: 'a member' },
  inviteHelpFor: { ar: 'ادخل بالبريد {email} لقبولها.', en: 'Sign in with {email} to accept it.' },
  inviteWeb: { ar: 'المتابعة في المتصفح', en: 'Continue in the browser' },
  inviteGoneTitle: { ar: 'هذه الدعوة لم تعد صالحة', en: 'This invitation is no longer open' },
  inviteGone: { ar: 'قُبلت من قبل أو أُلغيت أو انتهت مدتها. اطلب دعوة جديدة ممن دعاك.', en: 'It was accepted already, taken back, or ran out. Ask the person who invited you for a new one.' },
  inviteHelp: { ar: 'اقبلها في لبيب بالبريد الذي وصلت إليه الدعوة.', en: 'Accept it in Labib with the email it was sent to.' },
  inviteOpen: { ar: 'فتح لبيب لقبول الدعوة', en: 'Open Labib and accept' },
  noApp: { ar: 'إذا لم يكن لبيب على جهازك، {download} ثم ارجع إلى هذا الرابط.', en: 'Don’t have Labib? {download}, then come back to this link.' },
  noAppLink: { ar: 'نزّله أولا', en: 'Download it first' },
  joinTitle: { ar: 'الانضمام إلى مساحة عمل', en: 'Join a workspace' },
  joinOpen: { ar: 'يفتح هذا الزر لبيب على كمبيوترك ويُكتب الرمز تلقائيا.', en: 'Open Labib on your computer with this button, and the code is filled in for you.' },
  joinType: { ar: 'أو اختر «الانضمام إلى مساحة عمل» في لبيب واكتب هذا الرمز:', en: 'Or choose Join a workspace in Labib and type this code:' },
  // the test checkout
  testPayTitle: { ar: 'دفع تجريبي', en: 'Test payment' },
  testPayNote: { ar: 'صفحة للتجربة فقط: لا يُخصم أي مبلغ ولا توجد بطاقة. تعمل خارج الإنتاج ولحسابات محددة فقط.', en: 'For testing only: nothing is charged and there is no card. It works outside production, for listed accounts only.' },
  testPayAmount: { ar: 'المبلغ', en: 'Amount' },
  testPayAccount: { ar: 'الحساب', en: 'Account' },
  testPayApprove: { ar: 'ادفع (تجربة)', en: 'Pay (test)' },
  testPayDecline: { ar: 'ارفض الدفع (تجربة)', en: 'Decline (test)' },
  testPayNotAllowed: { ar: 'هذا الطلب غير متاح للدفع التجريبي.', en: 'This order can’t be paid on the test page.' },
  testPayDone: { ar: 'هذا الطلب لم يعد بانتظار الدفع.', en: 'This order is no longer waiting for payment.' },
  // what went wrong
  googleFailed: { ar: 'لم يكتمل الدخول بحساب Google. أعد المحاولة.', en: 'Signing in with Google didn’t finish. Try again.' },
  googleFailedMail: { ar: 'لم يكتمل الدخول بحساب Google. أعد المحاولة، أو استخدم البريد.', en: 'Signing in with Google didn’t finish. Try again, or use your email.' },
  googleUnverified: { ar: 'بريد حساب Google غير موثّق، ولا يمكن الدخول به.', en: 'Your Google account’s email isn’t verified, so it can’t sign in.' },
  errEmail: { ar: 'هذا البريد غير مكتمل. مثال: name@example.com', en: 'That email looks incomplete. Example: name@example.com' },
  errRate: { ar: 'تجاوزت عدد المحاولات. انتظر قليلا ثم أعد المحاولة.', en: 'Too many attempts. Wait a little, then try again.' },
  errClosed: { ar: 'التسجيل الجديد مغلق الآن. إذا كان لديك حساب، فاستخدم البريد المسجّل فيه.', en: 'New accounts are closed for now. If you have one already, use the email on it.' },
  errDigits: { ar: 'الرمز ناقص. اكتب الأرقام الستة كلها.', en: 'Type all six digits.' },
  errCode: { ar: 'الرمز غير صحيح. تحقق من الأرقام، أو اطلب رمزا جديدا.', en: 'That code isn’t right. Check the numbers, or ask for a new one.' },
  errExpired: { ar: 'انتهت صلاحية الرمز. اطلب رمزا جديدا.', en: 'That code has expired. Ask for a new one.' },
  errSend: { ar: 'تعذّر إرسال الرمز. أعد المحاولة بعد نصف دقيقة. وإذا تكرر ذلك فراسل الدعم: {support}', en: 'Couldn’t send the code. Try again in half a minute. If it keeps happening, write to support: {support}' },
  errOffline: { ar: 'لا يوجد اتصال بالإنترنت. تحقق من الاتصال ثم أعد المحاولة.', en: 'There’s no connection. Check your internet, then try again.' },
  errUndeliverable: { ar: 'تعذّر إيصال الرسائل إلى هذا البريد. تأكد من صحته، أو راسل الدعم: {support}', en: 'Our email can’t be delivered to this address. Check that it’s right, or write to us: {support}' },
  errGeneric: { ar: 'تعذّر تنفيذ الطلب. أعد المحاولة. وإذا تكرر ذلك فراسل الدعم: {support}', en: 'Couldn’t complete that. Try again. If it keeps happening, write to support: {support}' },
  // a page of its own for an address or a form that failed
  e404Title: { ar: 'هذه الصفحة غير موجودة', en: 'This page isn’t here' },
  e404: { ar: 'قد يكون الرابط تغيّر أو كُتب خطأ.', en: 'The link may have changed, or it was typed wrong.' },
  e403Title: { ar: 'لا يمكن فتح هذه الصفحة من هنا', en: 'You can’t open this from here' },
  e403: { ar: 'أعد المحاولة من صفحة الحساب. وإذا كان الأمر يخص فريقا، فاطلبه من مشرفه.', en: 'Open your account page and try from there. If it’s about a team, ask its admin.' },
  e429Title: { ar: 'تجاوز عدد المحاولات', en: 'Too many attempts' },
  e429: { ar: 'انتظر دقيقة ثم أعد المحاولة.', en: 'Wait a minute, then try again.' },
  e500Title: { ar: 'تعذّر تنفيذ الطلب', en: 'Couldn’t complete that' },
  e500: { ar: 'وقع خطأ في الخادم. أعد المحاولة بعد قليل. وإذا تكرر ذلك فراسل الدعم: {support}', en: 'The server had an error. Try again in a little while. If it keeps happening, write to support: {support}' },
  e400Title: { ar: 'تعذّر تنفيذ الطلب', en: 'Couldn’t complete that' },
  toAccount: { ar: 'صفحة الحساب', en: 'Go to your account' },
  toSignIn: { ar: 'تسجيل الدخول', en: 'Sign in' },
} as const;
export type PageText = keyof typeof T;
export const tr = (k: PageText, lang: Lang, v: Record<string, string> = {}): string => T[k][lang].replace(/\{(\w+)\}/g, (m, n: string) => v[n] ?? m);

/** what the pages' script says for a refusal, in the page's language (the server's `reason`, else its code or status) */
const errorTexts = (at: Shown): string => {
  const v = { support: at.support };
  const t = (k: PageText) => tr(k, at.lang, v);
  return js({
    email: t('errEmail'), rate: t('errRate'), closed: t('errClosed'), digits: t('errDigits'), code: t('errCode'), expired: t('errExpired'),
    send: t('errSend'), offline: t('errOffline'), undeliverable: t('errUndeliverable'), generic: t('errGeneric'),
  });
};
/**
 * What the pages' scripts share. `post`: a refusal is thrown as `{ key, wait }` (ERR's key; the seconds to wait, when the
 * server says). `say`: a box's words, or none. `hold`: a button that says how long until it works again.
 */
const PAGE_JS = (at: Shown): string => `const ERR=${errorTexts(at)},$=i=>document.getElementById(i),face=e=>{$('face').dataset.eyes=e};
const post=async(u,b)=>{let r;try{r=await fetch(u,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(b)})}catch{throw{key:'offline'}}const j=await r.json().catch(()=>({}));if(r.ok)return j;const e=j.error||{};throw{key:e.reason||(r.status===429?'rate':e.code==='signups_closed'?'closed':e.code==='suspended'?'stopped':e.code==='provider_error'?'send':e.code==='invalid_request'?'invalid':'generic'),wait:e.retryAfter}};
const say=(i,m)=>{const x=$(i);x.lastElementChild.textContent=m||'';x.hidden=!m};
const free=b=>{clearInterval(b.t);b.disabled=false;b.textContent=b.dataset.label};
const hold=(b,s)=>{clearInterval(b.t);const end=Date.now()+s*1000,go=()=>{const n=Math.ceil((end-Date.now())/1000);if(n<=0)return free(b);b.disabled=true;b.textContent=(n>90?${js(tr('waitMinutes', at.lang))}:${js(tr('waitSeconds', at.lang))}).replace('{what}',b.dataset.label).replace('{n}',n>90?Math.ceil(n/60):n)};go();b.t=setInterval(go,500)};
const busy=(b,m)=>{clearInterval(b.t);b.disabled=true;b.textContent=m};
const code=()=>$('code').value,clear=()=>{$('code').value='';$('code').dispatchEvent(new Event('input'))};
const bad=()=>{const n=$('code');n.setAttribute('aria-invalid','true');n.closest('.slots').classList.add('bad');n.focus()};
${CODE_JS}`;
const button = (id: string, label: string, cls: string, type = 'button'): string => `<button type="${type}" class="${cls}" id="${id}" data-label="${esc(label)}">${esc(label)}</button>`;

const STATUS_TEXT: Record<CloudAccountStatus | 'none', { ar: string; en: string }> = {
  active: { ar: 'فعّالة', en: 'Active' }, past_due: { ar: 'متأخرة الدفع', en: 'Payment overdue' }, on_hold: { ar: 'معلّقة', en: 'On hold' },
  cancelling: { ar: 'تنتهي بنهاية الفترة', en: 'Ends when this period ends' }, ended: { ar: 'منتهية', en: 'Ended' }, suspended: { ar: 'موقوفة', en: 'Suspended' },
  deleted: { ar: 'محذوفة', en: 'Deleted' }, none: { ar: 'بلا باقة', en: 'No plan' },
};
export const statusText = (s: CloudAccountStatus | undefined, lang: Lang): string => STATUS_TEXT[s ?? 'none'][lang];


/** what the app (PKCE) or the web page (`next`) started: carried through every step unchanged */
export interface SignInFlow { challenge?: string; state?: string; redirect?: string; next?: string }
const flowQuery = (f: SignInFlow, lang: Lang): string => {
  const q = new URLSearchParams();
  for (const k of ['challenge', 'state', 'redirect', 'next'] as const) if (f[k]) q.set(k, f[k]!);
  q.set('lang', lang);
  return q.toString();
};
/** where a person starts again after a step that failed */
export const signInHref = (f: SignInFlow, lang: Lang): string => `/sign-in?${flowQuery(f, lang)}`;

/**
 * The one step in, for someone with an account and someone new: Google first (when it is configured), or an email and then
 * the code sent to it. The app's PKCE values (or the web page's `next`) ride along unchanged, and both ways end at the same
 * place. The page never learns whether an address has an account, so it can't say. `error`: how the last try went (Google's
 * callback shows this page again).
 */
export function signInPage(at: Shown, flow: SignInFlow, o: { google: boolean; code: boolean; error?: PageText }): string {
  const { lang } = at;
  const t = (k: PageText) => tr(k, lang);
  const support = { support: mailLink(at.support) };
  const lead = o.google ? (o.code ? 'leadGoogle' : 'leadGoogleOnly') : 'leadMail';
  if (!o.google && !o.code) return layout(at, { title: t('signInTitle'), eyes: 'closed', body: `<h1>${esc(t('signInTitle'))}</h1><p>${fill(t('noWay'), support)}</p>` });
  const google = o.google ? `<a class="btn google" id="google" href="/auth/google/start?${esc(flowQuery(flow, lang))}">${GOOGLE_G}<span>${esc(t('google'))}</span></a>` : '';
  const mail = `<form id="mail" novalidate><div class="field"><label for="email">${esc(t('emailLabel'))}</label><input id="email" name="email" type="email" autocomplete="email" inputmode="email" autocapitalize="none" spellcheck="false" maxlength="254" required dir="ltr" placeholder="name@example.com" aria-describedby="e1"></div>
${errorBox('', 'e1')}<p class="hint" id="slow" role="status"></p>${button('send', t('sendCode'), o.google ? 'btn' : 'btn main', 'submit')}</form>`;
  const start = `<section id="start"><div class="head"><h1>${esc(t('signInTitle'))}</h1><p>${esc(t(lead))}</p></div>${o.error ? errorBox(t(o.error)) : ''}
${google}${o.google && o.code ? `<div class="or">${esc(t('or'))}</div>` : ''}${o.code ? mail : ''}<p class="hint">${esc(t('firstTime'))}</p>${o.code ? `<noscript>${errorBox(t('noScript'))}</noscript>` : ''}</section>`;
  if (!o.code) return layout(at, { title: t('signInTitle'), eyes: o.error ? 'end' : 'open', body: start });
  const app = !!flow.challenge && !flow.redirect!.startsWith('https://');
  const body = `${start}
<section id="step2" hidden><div class="head"><h1 tabindex="-1">${esc(t('codeTitle'))}</h1><p>${fill(t('codeSent'), { email: '<bdi id="to" dir="ltr"></bdi>' })}</p></div>${okBox('', 'note')}
<form id="give" novalidate>${codeField(t('codeLabel'), 'e2')}${errorBox('', 'e2')}${button('go', t('verify'), 'btn main', 'submit')}</form>
<p class="hint">${fill(t('noCode'), support)}</p><div class="row">${button('again', t('resend'), 'quiet')}${button('change', t('changeId'), 'quiet')}</div></section>
<section id="in" hidden><div class="head"><h1 tabindex="-1">${esc(t('done'))}</h1><p>${esc(t(app ? 'doneApp' : 'doneWeb'))}</p></div>${linkButton('#', t(app ? 'openApp' : 'goOn'), 'main', 'open')}</section>
<section id="stopped" hidden><div class="head"><h1 tabindex="-1">${esc(t('stoppedTitle'))}</h1><p>${fill(t('stopped'), support)}</p></div></section>`;
  const cfg = js({ challenge: flow.challenge ?? null, state: flow.state ?? null, redirect: flow.redirect ?? null, next: flow.next ?? null });
  // `sent`: the address a code was asked for, as typed. After a failed send the address's own limit still counts it for
  // half a minute, so the button waits that long
  const script = `const C=${cfg};
${PAGE_JS(at)}
let sent='';
const show=(i,e)=>{for(const s of ['start','step2','in','stopped'])$(s).hidden=s!==i;face(e);const h=$(i).querySelector('h1');if(i!=='step2'&&i!=='start')h.focus()};
const step2=(note,wait)=>{$('to').textContent=sent;clear();say('e2');say('note',note);show('step2','down');hold($('again'),wait);$('code').focus()};
const ask=async(b,box,first)=>{say(box);say('note');busy(b,${js(t('sending'))});face('end');const slow=setTimeout(()=>{if(first)$('slow').textContent=${js(t('slow'))};else say('note',${js(t('slow'))})},8000);
try{await post('/sign-in/otp/request',{identifier:sent,locale:${js(lang)}});free($('send'));step2(first?'':${js(t('resent'))},30)}
catch(x){if(first&&x.key==='rate'&&x.wait<=30){free(b);step2(${js(t('recent'))},x.wait)}else{const w=x.wait||(x.key==='send'?30:0);w?hold(b,w):free(b);if(x.key==='invalid'&&first)x.key='email';say(box,ERR[x.key]||ERR.generic);say('note');face(x.key==='email'?'down':'closed');if(first&&x.key==='email'){$('email').setAttribute('aria-invalid','true');$('email').focus()}}}
finally{clearTimeout(slow);$('slow').textContent=''}};
$('email').addEventListener('input',()=>{$('email').removeAttribute('aria-invalid');say('e1');if($('send').disabled&&$('email').value.trim()!==sent)free($('send'))});
$('mail').addEventListener('submit',e=>{e.preventDefault();if($('send').disabled)return;const v=$('email').value.trim();if(!v||!$('email').checkValidity()){say('e1',ERR.email);$('email').setAttribute('aria-invalid','true');$('email').focus();return}sent=v;ask($('send'),'e1',true)});
$('again').addEventListener('click',()=>ask($('again'),'e2',false));
$('change').addEventListener('click',()=>{say('e1');free($('send'));show('start','open');$('email').focus();$('email').select()});
$('give').addEventListener('submit',async e=>{e.preventDefault();const b=$('go');if(b.disabled)return;say('e2');say('note');if(code().length<6){say('e2',ERR.digits);bad();return}busy(b,${js(t('checking'))});face('end');
try{const j=await post('/sign-in/otp/complete',{identifier:sent,code:code(),challenge:C.challenge,state:C.state,redirect:C.redirect,next:C.next});$('open').href=j.redirectUrl;show('in','happy');location.href=j.redirectUrl}
catch(x){free(b);if(x.key==='stopped')return show('stopped','closed');if(x.key==='expired'){clear();free($('again'))}say('e2',ERR[x.key]||ERR.generic);face(x.key==='code'?'down':'closed');bad()}});
document.addEventListener('focusin',e=>{if(e.target.matches('input'))face('down')});document.addEventListener('focusout',e=>{if(e.target.matches('input')&&$('face').dataset.eyes==='down')face('open')});
addEventListener('pageshow',e=>{if(e.persisted)location.reload()});`;
  return layout(at, { title: t('signInTitle'), eyes: o.error ? 'end' : 'open', body, script });
}

export interface MessageParts { title: string; text: string; /** a second, quiet line; markup */ more?: string; eyes?: MarkEyes; link?: { href: string; label: string }; /** go there by itself */ auto?: boolean }
/** one thing said, and at most one thing to do. `{support}` in the text becomes the address to write to */
export function messagePage(at: Shown, m: MessageParts): string {
  const body = `<div class="head"><h1>${esc(m.title)}</h1><p>${fill(m.text, { support: mailLink(at.support) })}</p></div>${m.link ? linkButton(m.link.href, m.link.label, 'main', 'open') : ''}${m.more ? `<p class="hint">${m.more}</p>` : ''}`;
  return layout(at, { title: m.title, body, ...(m.eyes ? { eyes: m.eyes } : {}), ...(m.auto && m.link ? { script: `setTimeout(function(){location.href=${js(m.link.href)}},300)` } : {}) });
}
/** Jadawel is about to be connected to the phone's Labib: one button */
export const jadawelPage = (at: Shown, d: { email: string; request: string }): string => layout(at, {
  title: tr('jadawelAsk', at.lang), eyes: 'open',
  body: `<div class="head"><h1>${esc(tr('jadawelAsk', at.lang))}</h1><p>${fill(tr('jadawelAskText', at.lang), { email: `<bdi>${esc(d.email)}</bdi>` })}</p></div><form method="post" action="/jadawel"><input type="hidden" name="request" value="${esc(d.request)}"><button type="submit" class="btn main">${esc(tr('jadawelGo', at.lang))}</button></form>`,
});
/** an account is about to move to this email: one button */
export const changeEmailPage = (at: Shown, d: { to: string; token: string }): string => layout(at, {
  title: tr('emailMove', at.lang), eyes: 'open',
  body: `<div class="head"><h1>${esc(tr('emailMove', at.lang))}</h1><p>${fill(tr('emailMoveText', at.lang), { email: `<bdi dir="ltr">${esc(d.to)}</bdi>` })}</p></div><form method="post" action="/change-email"><input type="hidden" name="t" value="${esc(d.token)}"><button type="submit" class="btn main">${esc(tr('emailMoveGo', at.lang))}</button></form>`,
});
export const badLinkPage = (at: Shown): string => messagePage(at, { title: tr('badLinkTitle', at.lang), text: tr('badLink', at.lang), eyes: 'closed' });

/** an address that isn't there, or a form that was refused, for a browser. By its status alone: what was refused isn't told */
export function errorPage(at: Shown, status: number, retry?: string): string {
  const k = status === 404 ? 'e404' : status === 401 || status === 403 ? 'e403' : status === 429 ? 'e429' : status >= 500 ? 'e500' : null;
  const again = status === 429 || status >= 500;
  return messagePage(at, {
    title: tr(k ? `${k}Title` : 'e400Title', at.lang), text: tr(k ?? 'errGeneric', at.lang), eyes: 'closed',
    link: again && retry ? { href: retry, label: at.lang === 'ar' ? 'أعد المحاولة' : 'Try again' } : { href: '/account', label: tr('toAccount', at.lang) },
  });
}

const noApp = (at: Shown): string => fill(tr('noApp', at.lang), { download: `<a href="${esc(`${at.webUrl}${at.lang === 'ar' ? '' : '/en'}/download`)}">${esc(tr('noAppLink', at.lang))}</a>` });
/** a team invite's link: it is accepted in the app, by whoever has the address it was sent to */
export function invitePage(at: Shown, appLink: string, inv: { team: string; by: string; email: string; admin: boolean; expiresAt: number }): string {
  const l = at.lang;
  const set = (s: string) => `<bdi>${esc(s)}</bdi>`;
  const date = new Intl.DateTimeFormat(l === 'ar' ? 'ar-SA-u-ca-gregory-nu-latn' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Riyadh' }).format(inv.expiresAt);
  const lines = [
    `${fill(tr('inviteAs', l), { role: esc(tr(inv.admin ? 'inviteAdmin' : 'inviteMember', l)), date: set(date) })} ${esc(tr('inviteWhat', l))}`,
    fill(tr('inviteHelpFor', l), { email: `<bdi dir="ltr">${esc(inv.email)}</bdi>` }),
  ];
  return layout(at, {
    title: tr('inviteTitle', l), eyes: 'happy',
    body: `<div class="head"><h1>${fill(tr('inviteBy', l), { who: `<bdi dir="ltr">${esc(inv.by)}</bdi>`, team: set(inv.team) })}</h1>${lines.map((x) => `<p>${x}</p>`).join('')}</div>${linkButton('/app/', tr('inviteWeb', l), 'main')}${linkButton(appLink, tr('inviteOpen', l), '', 'open')}<p class="hint">${noApp(at)}</p>`,
  });
}
export const inviteGonePage = (at: Shown): string => messagePage(at, { title: tr('inviteGoneTitle', at.lang), text: tr('inviteGone', at.lang), eyes: 'closed', link: { href: '/app/', label: tr('openApp', at.lang) } });

/**
 * A workspace's join link (`/j/<code>`): a button that opens Labib with the code filled in (`labib://cloud/join`), and
 * the code itself to type in Join a workspace, for a computer where the button does nothing (no Labib there yet, or a
 * browser that won't open apps).
 */
export function joinPage(at: Shown, code: string, appLink: string): string {
  const t = (k: PageText) => esc(tr(k, at.lang));
  return layout(at, { title: tr('joinTitle', at.lang), eyes: 'down', body: `<div class="head"><h1>${t('joinTitle')}</h1><p>${t('joinOpen')}</p></div>${linkButton(appLink, tr('openApp', at.lang), 'main', 'open')}
<p>${t('joinType')}</p><p class="big" dir="ltr"><bdi>${esc(code)}</bdi></p><p class="hint">${noApp(at)}</p>` });
}

/** "3 more months" as a person reads it («لـ3 أشهر أخرى», the count agreeing) */
export function monthsMore(n: number, lang: Lang): string {
  if (lang === 'en') return `${n} more month${n === 1 ? '' : 's'}`;
  return n === 1 ? 'لشهر واحد آخر' : n === 2 ? 'لشهرين آخرين' : n <= 10 ? `لـ${n} أشهر أخرى` : `لـ${n} شهرا آخر`;
}
const sarText = (halalas: number): string => { const v = halalas / 100; return Number.isInteger(v) ? String(v) : v.toFixed(2); };

export interface AccountPageData {
  /** a link at the foot of the page (deleting the account) */
  more?: { href: string; label: string };
  /** what the plan is charged each period, in halalas; `offer`: at an offer's price for now, the plan's own (`regular`) struck through beside it */
  price?: { /** given for nothing by Labib's owner */ free?: boolean; amount: number; interval: 'monthly' | 'yearly'; offer?: { regular: number; monthsLeft: number | null } };
  heading: string; planName: string | null; status: CloudAccountStatus | undefined; periodEnd: number | null; cancelling: boolean; canManage: boolean;
  /** where the renewal's form goes, and this page's own address */
  action: string; self: string;
  /** its last renewal wasn't paid: the day it stops, which is its end once cancelled */
  stopsAt?: number;
  /** its next period can't be charged: there is no saved card */
  noCard?: boolean;
  /** a payment is owed, and can be made from here */
  owed?: boolean;
  /** a team's plan that ended, on an admin's page: it can be started again; until when what it had is kept (null: it is gone) */
  again?: { keptUntil: number | null };
  /** the person's own page, where Google is set up and their email is confirmed: is it connected */
  google?: { connected: boolean };
  /** asked to cancel the renewal: the page asks once more */
  asked?: boolean;
  /** a team's page, not the person's own */
  team?: boolean;
  /** the team's plan is charged to this person's card (whether they manage it or not); asked to take it off: the page asks once more; just taken off */
  yourCard?: boolean; askedCard?: boolean; cardGone?: boolean;
  /** the person's own page: the teams their card pays for */
  paysFor?: { href: string; name: string }[];
  /** the person's own account's; `confirm`: it isn't confirmed and a code can be sent to it (`confirmEmailOf`) */
  email?: { address: string; verified: boolean; confirm: CloudAccount['confirmEmail'] };
}
/**
 * Confirm the account's email: send a code (a new account's went by itself), then give it back. An account from before
 * passwords went still has one: there the code makes the account the address's owner's (app.ts), and the others go.
 */
function verifySection(at: Shown, email: string, v: NonNullable<CloudAccount['confirmEmail']>): { body: string; script: string } {
  const { lang } = at;
  const line = (key: 'verifyWhy' | 'verifySent') => fill(tr(key, lang), { email: `<bdi dir="ltr">${esc(email)}</bdi>` });
  const sent = !!v.codeUntil;
  return {
    body: `<section class="apart" id="verify"><div class="head"><h2>${esc(tr('verifyTitle', lang))}</h2><p id="ask"${sent ? ' hidden' : ''}>${line('verifyWhy')}</p><p id="went"${sent ? '' : ' hidden'}>${line('verifySent')}</p>${v.password ? `<p class="hint">${esc(tr('verifyOthers', lang))}</p>` : ''}</div>
${errorBox('', 'e2')}${okBox('', 'note')}<form id="v1"${sent ? ' hidden' : ''}>${button('send', tr('verifySend', lang), 'btn main', 'submit')}</form>
<form id="v2" novalidate${sent ? '' : ' hidden'}>${codeField(tr('codeLabel', lang), 'e2')}${button('go', tr('verifyGo', lang), 'btn main', 'submit')}${button('again', tr('resend', lang), 'quiet')}</form></section>`,
    script: `${PAGE_JS(at)}
const ask=async b=>{say('e2');say('note');busy(b,${js(tr('sending', lang))});try{const j=await post('/account/verify-email/request',{locale:${js(lang)}});if(j.emailVerified)return location.reload();free(b);$('v1').hidden=$('ask').hidden=true;$('v2').hidden=$('went').hidden=false;clear();say('note',${js(tr('resent', lang))});hold($('again'),30);$('code').focus()}catch(x){const w=x.wait||(x.key==='send'?30:0);w?hold(b,w):free(b);say('e2',ERR[x.key]||ERR.generic)}};
$('v1').addEventListener('submit',e=>{e.preventDefault();ask($('send'))});$('again').addEventListener('click',()=>ask($('again')));
$('v2').addEventListener('submit',async e=>{e.preventDefault();const b=$('go');if(b.disabled)return;say('e2');say('note');if(code().length<6){say('e2',ERR.digits);bad();return}busy(b,${js(tr('checking', lang))});try{await post('/account/verify-email',{code:code()});location.reload()}catch(x){free(b);if(x.key==='expired'){clear();free($('again'))}say('e2',ERR[x.key]||ERR.generic);bad()}});`,
  };
}
export function accountPage(at: Shown, d: AccountPageData): string {
  const { lang } = at;
  const t = (k: PageText) => esc(tr(k, lang));
  const date = (ms: number) => new Intl.DateTimeFormat(lang === 'ar' ? 'ar-SA-u-ca-gregory-nu-latn' : 'en-GB', { dateStyle: 'long', timeZone: 'Asia/Riyadh' }).format(ms);
  const form = (what: 'cancel' | 'keep' | 'pay' | 'card' | 'again', label: PageText, cls: string) => `<form method="post" action="${esc(d.action)}"><input type="hidden" name="do" value="${what}"><button type="submit" class="btn ${cls}">${t(label)}</button></form>`;
  const manage = !!d.planName && d.canManage;
  if (d.asked && manage && !d.cancelling) {
    return layout(at, { title: tr('askTitle', lang), eyes: 'end', body: `<div class="head"><h1>${t('askTitle')}</h1>${d.periodEnd ? `<p>${esc(tr(d.stopsAt ? 'askNoteOwed' : 'askNote', lang, { date: date(d.stopsAt ?? d.periodEnd) }))}</p>` : ''}</div>${linkButton(d.self, tr('keep', lang))}${form('cancel', 'askYes', 'no')}` });
  }
  if (d.askedCard && d.yourCard && d.periodEnd) {
    const owed = d.status === 'past_due' || d.status === 'on_hold';
    return layout(at, { title: tr('cardAsk', lang), eyes: 'end', body: `<div class="head"><h1>${t('cardAsk')}</h1><p>${esc(tr(owed ? 'cardNoteOwed' : 'cardNote', lang, { date: date(d.periodEnd) }))}</p></div>${linkButton(d.self, tr('cardKeep', lang))}${form('card', 'cardOff', 'no')}` });
  }
  const per = (halalas: number): string => tr(d.price?.interval === 'yearly' ? 'priceYear' : 'priceMonth', lang, { amount: sarText(halalas) });
  const o = d.price?.offer;
  // under an offer: the plan's own price struck through beside what is charged, and for how long, so the later price is known
  // one month left at the offer's price is said as that, never as a price a month
  const once = o?.monthsLeft === 1;
  const price = !d.price ? '' : `<dt>${t('price')}</dt><dd>${o
    ? `<s>${esc(per(o.regular))}</s> <strong>${esc(once ? tr('priceOnce', lang, { amount: sarText(d.price.amount) }) : per(d.price.amount))}</strong><small>${t('offer')}: ${esc(o.monthsLeft === null ? tr('offerKept', lang) : once ? tr('offerOnce', lang, { regular: per(o.regular) }) : tr('offerLeft', lang, { months: monthsMore(o.monthsLeft, lang), regular: per(o.regular) }))}</small>`
    : esc(d.price.free ? tr('priceFree', lang) : per(d.price.amount))}</dd>`;
  // nothing is said of an unconfirmed email where it can't be confirmed
  const email = d.email && (d.email.verified || d.email.confirm)
    ? `<dt>${t('emailRow')}</dt><dd><bdi dir="ltr">${esc(d.email.address)}</bdi><small>${t(d.email.verified ? 'emailYes' : 'emailNo')}</small></dd>`
    : '';
  const plan = d.planName
    ? `<dt>${t('plan')}</dt><dd>${esc(d.planName)} <span class="chip${d.status === 'active' ? '' : ' warn'}">${esc(statusText(d.status, lang))}</span></dd>${price}${d.periodEnd && d.status !== 'ended' && (d.cancelling || !d.price?.free) ? `<dt>${t(d.cancelling ? 'ends' : d.noCard ? 'paidUntil' : 'renews')}</dt><dd>${esc(date((d.cancelling && d.stopsAt) || d.periodEnd))}</dd>` : ''}`
    : '';
  const none = d.planName ? '' : `<p>${t(d.team ? 'noneTeam' : 'none')}</p>${d.team ? '' : linkButton(`${at.webUrl}${lang === 'ar' ? '' : '/en'}/pricing`, tr('seePlans', lang), d.email?.confirm ? '' : 'main')}`;
  const card = d.noCard && manage && d.periodEnd ? `<p>${esc(tr('noCard', lang, { date: date(d.periodEnd) }))}</p>` : '';
  const act = !manage ? '' : d.cancelling ? form('keep', 'keep', 'main') : `${d.owed ? form('pay', 'payCard', 'main') : ''}${linkButton(`${d.self}?ask=cancel`, tr('cancel', lang), '')}`;
  const again = d.again ? `<p>${esc(d.again.keptUntil ? tr('endedKept', lang, { date: date(d.again.keptUntil) }) : tr('endedGone', lang))}</p>${form('again', 'startAgain', 'main')}` : '';
  const connected = d.google?.connected ? `<dt><bdi dir="ltr">Google</bdi></dt><dd>${t('googleYes')}</dd>` : '';
  const connect = d.google && !d.google.connected && d.email ? `<section class="apart"><div class="head"><h2>${t('googleTitle')}</h2><p>${fill(tr('googleWhy', lang), { email: `<bdi dir="ltr">${esc(d.email.address)}</bdi>` })}</p></div><a class="btn google" href="/account/google?lang=${lang}">${GOOGLE_G}<span>${t('google')}</span></a></section>` : '';
  const mine = d.yourCard ? `<p>${t('yourCard')}</p>${linkButton(`${d.self}?ask=card`, tr('cardOff', lang), '')}` : '';
  const paysFor = d.paysFor?.length ? `<section class="apart"><div class="head"><h2>${t('paysFor')}</h2></div>${d.paysFor.map((x) => linkButton(x.href, x.name, '')).join('')}</section>` : '';
  const verify = d.email?.confirm ? verifySection(at, d.email.address, d.email.confirm) : null;
  const foot = `<div class="row apart"><form method="post" action="/account/sign-out"><button type="submit" class="quiet">${t('signOut')}</button></form>${d.more ? `<a class="quiet" href="${esc(d.more.href)}">${esc(d.more.label)}</a>` : ''}</div>`;
  return layout(at, {
    title: d.heading, ...(verify ? { script: verify.script } : {}),
    body: `<h1>${esc(d.heading)}</h1>${d.planName && d.cancelling ? okBox(tr(d.stopsAt ? 'cancelledOwed' : 'cancelled', lang)) : ''}${d.cardGone ? okBox(tr('cardGone', lang)) : ''}${email || plan ? `<dl>${email}${connected}${plan}</dl>` : ''}${card}${none}${act}${again}${mine}${paysFor}${connect}${verify?.body ?? ''}${foot}`,
  });
}

/** the test checkout (fake payments only, outside production, listed accounts only): approve or decline an order */
export function testCheckoutPage(at: Shown, d: { action: string; token: string; planName: string; amountHalalas: number; email: string }): string {
  const t = (k: PageText) => esc(tr(k, at.lang));
  const form = (result: 'approve' | 'decline', label: PageText, cls = '') => `<form method="post" action="${esc(d.action)}"><input type="hidden" name="token" value="${esc(d.token)}"><input type="hidden" name="result" value="${result}"><button type="submit" class="btn${cls}">${t(label)}</button></form>`;
  return layout(at, { title: tr('testPayTitle', at.lang), body: `<div class="head"><h1>${t('testPayTitle')}</h1><p class="hint">${t('testPayNote')}</p></div>
<dl><dt>${t('plan')}</dt><dd>${esc(d.planName)}</dd><dt>${t('testPayAmount')}</dt><dd><bdi dir="ltr">${esc((d.amountHalalas / 100).toFixed(2))} SAR</bdi></dd><dt>${t('testPayAccount')}</dt><dd><bdi dir="ltr">${esc(d.email)}</bdi></dd></dl>
${form('approve', 'testPayApprove', ' main')}${form('decline', 'testPayDecline')}` });
}
