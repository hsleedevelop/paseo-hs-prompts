import { useRpc, useSettings } from "@getpaseo/plugin/client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { listPrompts } from "../shared/prompts";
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

/** The host's settings, or null while they load or when they are invalid. */
export function useHsSettings(): HsSettings | null {
  const settings = useSettings(hsSettings);
  return settings.status === "ready" ? settings.values : null;
}
