import { useRpc, useSettings } from "@getpaseo/plugin/client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { getSyncState, listPrompts } from "../shared/prompts";
import { hsSettings, type HsSettings } from "../shared/settings";

const KEY = ["hs-prompts", "list"] as const;

/** The active or archived prompts, read again each time a list opens. */
export function useLibrary(archived = false, enabled = true) {
  const list = useRpc(listPrompts);
  return useQuery({ queryKey: [...KEY, archived], queryFn: () => list({ archived }), enabled, refetchOnMount: "always" });
}

/** Call after anything that changes prompt files. */
export function useLibraryChanged() {
  const queries = useQueryClient();
  return () => queries.invalidateQueries({ queryKey: KEY });
}

/**
 * Call where a list opens. With automatic Git sync, pulls in the background (the host limits how
 * often) and shows what arrived.
 */
export function usePullOnOpen() {
  const state = useRpc(getSyncState);
  const libraryChanged = useLibraryChanged();
  useEffect(() => {
    let open = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const check = async (opened: boolean, triesLeft: number): Promise<void> => {
      const { enabled, mode, running } = await state({ opened });
      if (!open || !enabled || mode === "manual") return;
      if (triesLeft > 0 && (running || opened)) timer = setTimeout(() => void check(false, triesLeft - 1).catch(() => undefined), 1_500);
      else if (!running) await libraryChanged();
    };
    // Sync problems are shown in settings; the list works without it.
    check(true, 10).catch(() => undefined);
    return () => {
      open = false;
      clearTimeout(timer);
    };
  }, []);
}

/** The host's settings, or null while they load or when they are invalid. */
export function useHsSettings(): HsSettings | null {
  const settings = useSettings(hsSettings);
  return settings.status === "ready" ? settings.values : null;
}
