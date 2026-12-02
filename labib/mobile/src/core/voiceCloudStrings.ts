/**
 * Settings > Voice's read-only line about the computer's cloud voice (cloud voice by API, set up on the computer), in
 * English and Arabic: joined into strings.ts's tables, so i18n.test.ts holds the two languages to the same keys.
 */
export const voiceCloudEn = {
  'vcloud.title': 'Cloud voice on {computer}',
  'vcloud.hearing': 'Hearing: {provider}',
  'vcloud.speaking': 'Speaking: {provider}',
  'vcloud.own': 'the computer’s own model',
  'vcloud.none': '{computer} hears and speaks with its own models.',
  'vcloud.kind.elevenlabs': 'ElevenLabs',
  'vcloud.kind.fish': 'Fish Audio',
  'vcloud.kind.openai': 'OpenAI-compatible',
  'vcloud.kind.google': 'Google Live',
  'vcloud.named': '{name} ({kind})',
  'vcloud.keys': 'Providers and their keys are set up on the computer, in Settings › Voice. This phone never holds a key.',
  'vcloud.phone': 'While this phone hears and reads on its own, these don’t apply to it.',
  'vcloud.fallback': 'If a provider fails, the computer uses its own model instead and says so in one line.',
} as const;

export const voiceCloudAr: Record<keyof typeof voiceCloudEn, string> = {
  'vcloud.title': 'الصوت السحابي على {computer}',
  'vcloud.hearing': 'السمع: {provider}',
  'vcloud.speaking': 'النطق: {provider}',
  'vcloud.own': 'نموذج الكمبيوتر نفسه',
  'vcloud.none': 'يسمع {computer} ويتكلم بنماذجه الخاصة.',
  'vcloud.kind.elevenlabs': 'ElevenLabs',
  'vcloud.kind.fish': 'Fish Audio',
  'vcloud.kind.openai': 'متوافق مع OpenAI',
  'vcloud.kind.google': 'Google Live',
  'vcloud.named': '{name} ({kind})',
  'vcloud.keys': 'المزوّدون ومفاتيحهم يُضبطون على الكمبيوتر، في الإعدادات › الصوت. ولا يحمل هذا الجوال أي مفتاح.',
  'vcloud.phone': 'ما دام هذا الجوال يسمع ويقرأ بنفسه، فلا ينطبق هذا عليه.',
  'vcloud.fallback': 'إن تعثّر المزوّد، استخدم الكمبيوتر نموذجه الخاص بدلًا منه وقال ذلك في سطر واحد.',
};
