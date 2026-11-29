/**
 * The Inspector's place in the window: a root of its own (`connectInspector`), so AppuBot's layout needs no edit, with
 * the panel drawn only while it is open, and the shortcut (⌘⇧D on a Mac, Ctrl+Shift+D elsewhere) that opens and closes
 * it while the Inspector is on (Settings › About › Developer). The panel is a chunk of its own, fetched when it first opens.
 */
import { lazy, Suspense, useEffect, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import { getInspector, setInspectorBridge, subscribeInspector, toggleInspector, type InspectorBridge } from './inspectorStore';
import { isInspectorShortcut } from './view';

const InspectorPanel = lazy(() => import('./InspectorPanel').then((m) => ({ default: m.InspectorPanel })));

export function InspectorHost() {
  const ui = useSyncExternalStore(subscribeInspector, getInspector, getInspector);
  const mac = !!ui.bridge?.mac;
  const on = !!ui.enabled;
  useEffect(() => {
    if (!on) return;
    const onKey = (e: KeyboardEvent): void => {
      if (e.defaultPrevented || e.repeat || !isInspectorShortcut(e, mac)) return;
      e.preventDefault();
      toggleInspector();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [on, mac]);
  if (!ui.open || !ui.bridge) return null;
  return <Suspense fallback={null}><InspectorPanel /></Suspense>;
}

let mounted = false;

/** Hands the Inspector the app's bridge and puts it in the window (once). */
export function connectInspector(bridge: InspectorBridge): void {
  setInspectorBridge(bridge);
  if (mounted || typeof document === 'undefined') return;
  mounted = true;
  const el = document.createElement('div');
  el.id = 'labib-inspector-root';
  document.body.append(el);
  createRoot(el).render(<InspectorHost />);
}
