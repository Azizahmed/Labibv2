/**
 * A bot's outward action counting down on the computer (core/outward.ts), as the desktop's notice shows it: the bot's
 * face, what it is about to do, a bar that empties toward the line's start (right to left in Arabic, as the screen's
 * direction lays it out) with the seconds left, and Undo; then, for a moment, what became of it.
 */
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import type { Bot } from '@appubot/protocol';
import { left, outwardView, undoneLine, type OutwardItem } from '../core/outward';
import { undoOutward } from '../platform/app';
import { haptics } from '../platform/haptics';
import { BotFace } from './BotFace';
import { useWords } from './hooks';
import { AppText, Button, Card } from './kit';
import { radius, space, useTheme } from './theme';

const TICK_MS = 250;

function useNow(running: boolean): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(timer);
  }, [running]);
  return now;
}

export function OutwardCard({ item, bot }: { item: OutwardItem; bot?: Pick<Bot, 'id' | 'color' | 'name'> }) {
  const { t, lang } = useWords();
  const { c } = useTheme();
  const view = outwardView(item, bot?.name, lang);
  const now = useNow(view.counting);
  const { seconds, share } = left(item, now);
  const [failed, setFailed] = useState(false);
  const undo = async () => {
    setFailed(false);
    const sent = await undoOutward(item.id);
    if (sent) haptics.success(); else { haptics.error(); setFailed(true); }
  };
  const title = t(view.title.key, view.title.params);
  const line = item.outcome === 'undone' ? t(undoneLine(item)) : view.what;
  return (
    <Card style={{ gap: space.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.md }}>
        {bot ? <BotFace bot={bot} size={36} activity={{ waiting: view.counting }} /> : null}
        <View style={{ flex: 1, gap: 2 }} accessibilityLiveRegion="polite">
          <AppText weight="semibold">{title}</AppText>
          {line ? <AppText size="small" tone="muted">{line}</AppText> : null}
        </View>
      </View>
      {view.counting ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
          <View
            accessibilityRole="progressbar"
            accessibilityLabel={t('outward.leftLong', { n: seconds })}
            accessibilityValue={{ min: 0, max: Math.ceil(item.delayMs / 1000), now: seconds }}
            style={{ flex: 1, height: 4, borderRadius: radius.pill, backgroundColor: c.surface2, overflow: 'hidden', flexDirection: 'row' }}
          >
            {/* the fill holds to the row's start: the left in English, the right in Arabic */}
            <View style={{ width: `${share * 100}%`, height: 4, borderRadius: radius.pill, backgroundColor: c.accent }} />
          </View>
          <AppText size="small" tone="muted" weight="semibold" accessible={false} style={{ minWidth: 36 }}>{t('outward.left', { n: seconds })}</AppText>
        </View>
      ) : null}
      {failed ? <AppText size="small" tone="danger">{t('outward.undoFailed')}</AppText> : null}
      {view.counting ? (
        <Button variant="strong" label={t('outward.undo')} haptic={false} busy={!!item.undoing} disabled={!!item.undoing} onPress={() => void undo()} />
      ) : null}
    </Card>
  );
}
