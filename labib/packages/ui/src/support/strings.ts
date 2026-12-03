/** Support (`labib.support.*`): email to Labib's own address, the only way to reach Labib's people. Spread into i18n.ts. */
type Table = Record<string, string>;

export const SUPPORT_EN: Table = {
  'labib.support.email': 'Email support',
  'labib.support.about': 'Stuck, found a bug or have an idea? Write to {email} and Labib’s team will answer.',
  'labib.support.find': 'Support: email {email}',
  'labib.support.subject': 'Labib support',
};

export const SUPPORT_AR: Table = {
  'labib.support.email': 'راسل الدعم',
  'labib.support.about': 'واجهتك مشكلة أو لديك فكرة؟ اكتب إلى {email} وسيرد عليك فريق لبيب.',
  'labib.support.find': 'الدعم: راسل {email}',
  'labib.support.subject': 'دعم لبيب',
};
