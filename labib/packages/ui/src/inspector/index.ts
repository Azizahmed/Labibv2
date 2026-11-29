/**
 * @labib/ui/inspector: the developer Inspector in the window (its main-process side is @labib/inspector).
 * `connectInspector` is called once by the app with its bridge; Settings uses `useInspectorSetting` for its switch.
 */
import { useSyncExternalStore } from 'react';
import { getInspector, openInspector, setInspectorEnabled, subscribeInspector } from './inspectorStore';
import { shortcutLabel } from './view';

export { connectInspector } from './InspectorHost';
export { closeInspector, getInspector, openInspector, setInspectorEnabled, subscribeInspector, toggleInspector, type InspectorBridge, type InspectorUi } from './inspectorStore';
export { isInspectorShortcut, shortcutLabel } from './view';

/** What Settings' switch needs: whether it is on (null: not known yet), how to switch it, open it, and its shortcut. */
export function useInspectorSetting(): { enabled: boolean | null; setEnabled: (on: boolean) => void; open: () => void; keys: string } {
  const ui = useSyncExternalStore(subscribeInspector, getInspector, getInspector);
  return {
    enabled: ui.bridge ? ui.enabled : null,
    setEnabled: (on) => void setInspectorEnabled(on),
    open: openInspector,
    keys: shortcutLabel(!!ui.bridge?.mac),
  };
}
