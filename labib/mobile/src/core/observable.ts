/**
 * The smallest store that React can read with `useSyncExternalStore`: a value, a way to replace it, and a way to hear
 * of that. The app's model (platform/app.ts) is one of these; keeping it free of React lets its logic run in tests.
 */
export interface Store<T> {
  get(): T;
  /** replace the value with `next(current)`; listeners hear of it only when it is a different object */
  set(next: (cur: T) => T): void;
  subscribe(listener: () => void): () => void;
}

export function createStore<T>(initial: T): Store<T> {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set(next) {
      const v = next(value);
      if (v === value) return;
      value = v;
      for (const l of [...listeners]) l();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}
