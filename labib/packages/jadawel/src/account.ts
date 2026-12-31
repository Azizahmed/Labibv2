/**
 * What someone is told of their Jadawel account once it is connected: on the page the browser ends on (connected.ts) and on
 * Jadawel's page in Labib. `made`: the account was made for them and has no password yet. `had`: they had one already.
 */
export const JADAWEL_ACCOUNT = {
  ar: {
    made: 'أنشأنا لك حسابا جديدا في جداول، وفيه تُحفظ بياناتك.',
    madeHow: 'للدخول إلى حسابك، افتح جداول واضغط «المتابعة بحساب لبيب»، ثم اكتب بريدك والرمز الذي يصلك عليه. وبعد الدخول يمكنك تعيين كلمة مرور من «إعداداتي».',
    had: 'ربطنا حسابك الحالي في جداول. ادخل إليه كما اعتدت، أو اضغط «المتابعة بحساب لبيب» في صفحة الدخول.',
  },
  en: {
    made: 'We made you a new Jadawel account, and your data is kept there.',
    madeHow: 'To sign in to it, open Jadawel and press “Continue with Labib”, then enter your email and the code we send to it. Once you’re in, you can set a password under “My settings”.',
    had: 'We connected the Jadawel account you already have. Sign in to it as usual, or press “Continue with Labib” on its sign-in page.',
  },
} as const;
