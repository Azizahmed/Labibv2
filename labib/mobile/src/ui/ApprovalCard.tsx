/** One request waiting for the person: who asks, what for, the facts, and three answers. */
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { Card as ApprovalData } from '../core/approvals';
import { respond } from '../platform/app';
import { useWords } from './hooks';
import { AppText, Button, Card } from './kit';
import { color, font, radius, space } from './theme';

export function ApprovalCard({ card }: { card: ApprovalData }) {
  const { t } = useWords();
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const answer = async (optionId: string) => {
    setBusy(optionId);
    setFailed(false);
    const ok = await respond(card.id, optionId);
    // answered: the card goes with the computer's `permission.resolved`; a failed answer stays for another try
    if (!ok) { setFailed(true); setBusy(null); }
  };
  const what = card.what.key ? t(card.what.key, card.what.params) : card.what.title;
  const { allowOnce, allowAlways, reject } = card.choices;
  return (
    <Card style={{ gap: space.md }}>
      <AppText weight="semibold" auto>{t('approvals.wantsTo', { bot: card.botName || t('approvals.aBot'), what })}</AppText>
      {card.details.length ? (
        <View style={styles.details}>
          {card.details.map((d, i) => (
            <View key={i} style={{ gap: 2 }}>
              <AppText size="tiny" tone="faint">{d.name}</AppText>
              <AppText size="small" selectable style={{ fontFamily: font.mono, textAlign: 'left', writingDirection: 'ltr' }}>{d.value}</AppText>
            </View>
          ))}
        </View>
      ) : null}
      {failed ? <AppText size="small" tone="danger">{t('approvals.failed')}</AppText> : null}
      <View style={{ gap: space.sm }}>
        {allowOnce ? <Button label={t('approvals.allowOnce')} icon="check" busy={busy === allowOnce.optionId} disabled={!!busy} onPress={() => void answer(allowOnce.optionId)} /> : null}
        <View style={{ flexDirection: 'row', gap: space.sm }}>
          {allowAlways ? <Button style={{ flex: 1 }} variant="secondary" label={t('approvals.allowAlways')} busy={busy === allowAlways.optionId} disabled={!!busy} onPress={() => void answer(allowAlways.optionId)} /> : null}
          {reject ? <Button style={{ flex: 1 }} variant="ghost" label={t('approvals.reject')} busy={busy === reject.optionId} disabled={!!busy} onPress={() => void answer(reject.optionId)} /> : null}
        </View>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  details: { backgroundColor: color.sunken, borderRadius: radius.sm, padding: space.md, gap: space.sm },
});
