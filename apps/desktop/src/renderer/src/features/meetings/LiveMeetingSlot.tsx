/**
 * Persistent live meeting bar mounted in MainLayout so users can switch agents or tabs while a meeting stays live.
 */
import { LiveBar } from '@labib/ui/meetings';
import { meetingsBridge } from './controller';

export function LiveMeetingSlot() {
  return <LiveBar bridge={meetingsBridge} />;
}
