import { useSyncExternalStore } from "react";

/** A small keyed store shared by components that Paseo mounts in separate places. */
export function createStore<Value>() {
  const values = new Map<string, Value>();
  const listeners = new Set<() => void>();
  const changed = () => {
    for (const listener of [...listeners]) listener();
  };
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  };
  return {
    get: (key: string) => values.get(key),
    set(key: string, value: Value | null) {
      if (value === null) {
        if (!values.delete(key)) return;
      } else values.set(key, value);
      changed();
    },
    clear() {
      values.clear();
      changed();
    },
    subscribe,
    use: (key: string) => useSyncExternalStore(subscribe, () => values.get(key)),
  };
}
