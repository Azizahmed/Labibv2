/**
 * One request waiting for the person, as the desktop's approval card: who asks (its face), what for, the facts in
 * code type, and three answers with big targets (allow once first, always allow, reject).
 */
import { useState } from 'react';
import { View } from 'react-native';
import type { Bot } from '@appubot/protocol';
import type { Card as ApprovalData } from '../core/approvals';
import { respond } from '../platform/app';
import { haptics } from '../platform/haptics';
import { BotFace } from './BotFace';
import { useWords } from './hooks';
import { Icon } from './Icon';
import { AppText, atSide, Button, Card } from './kit';
import { makeStyles, radius, space, useTheme } from './theme';

export function ApprovalCard({ card, bot }: { card: ApprovalData; bot?: Pick<Bot, 'id' | 'color'> }) {
  const { t, rtl } = useWords();
  const { c } = useTheme();
  const s = useStyles();
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const answer = async (optionId: string, ok: boolean) => {
    setBusy(optionId);
    setFailed(false);
    const sent = await respond(card.id, optionId);
    // answered: the card goes with the computer's `permission.resolved`; a failed answer stays for another try
    if (sent) { if (ok) haptics.success(); else haptics.tick(); } else { haptics.error(); setFailed(true); setBusy(null); }
  };
  const what = card.what.key ? t(card.what.key, card.what.params) : card.what.title;
  const { allowOnce, allowAlways, reject } = card.choices;
  return (
    <Card style={{ gap: space.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.md }}>
        {bot ? <BotFace bot={bot} size={36} activity={{ waiting: true }} /> : <View style={s.icon}><Icon name="shield" size={18} color={c.accentStrong} /></View>}
        <View style={{ flex: 1, gap: 2 }}>
          <AppText weight="semibold" auto>{t('approvals.wantsTo', { bot: card.botName || t('approvals.aBot'), what })}</AppText>
        </View>
      </View>
      {card.details.length ? (
        <View style={s.details}>
          {card.details.map((d, i) => (
            <View key={i} style={{ gap: 2 }}>
              <AppText size="note" tone="muted" auto own>{d.name}</AppText>
              {/* a command or a path reads left to right, from the left, in either language */}
              <AppText size="small" selectable numberOfLines={8} style={[{ fontFamily: s.mono.fontFamily }, atSide('ltr', rtl)]}>{d.value}</AppText>
            </View>
          ))}
        </View>
      ) : null}
      {failed ? <AppText size="small" tone="danger">{t('approvals.failed')}</AppText> : null}
      <View style={{ gap: space.sm }}>
        {allowOnce ? <Button variant="strong" label={t('approvals.allowOnce')} icon="check" haptic={false} busy={busy === allowOnce.optionId} disabled={!!busy} onPress={() => void answer(allowOnce.optionId, true)} /> : null}
        <View style={{ flexDirection: 'row', gap: space.sm }}>
          {allowAlways ? <Button style={{ flex: 1 }} variant="secondary" label={t('approvals.allowAlways')} haptic={false} busy={busy === allowAlways.optionId} disabled={!!busy} onPress={() => void answer(allowAlways.optionId, true)} /> : null}
          {reject ? <Button style={{ flex: 1 }} variant="danger" label={t('approvals.reject')} haptic={false} busy={busy === reject.optionId} disabled={!!busy} onPress={() => void answer(reject.optionId, false)} /> : null}
        </View>
      </View>
    </Card>
  );
}

const useStyles = makeStyles((t) => ({
  icon: { width: 36, height: 36, borderRadius: radius.controlLg, backgroundColor: t.c.accentSoft, alignItems: 'center', justifyContent: 'center' },
  details: { backgroundColor: t.c.codeBg, borderRadius: radius.control, padding: space.md, gap: space.sm, borderWidth: 1, borderColor: t.c.borderSubtle },
  mono: { fontFamily: t.font.mono },
}));
