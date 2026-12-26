import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { statsSchema, type SuggestionStats } from "../../shared/suggestions.ts";

const KEEP_DAYS = 60;
const zero = (): SuggestionStats => ({ offered: 0, used: 0, tab: 0, sentAsIs: 0, changed: 0 });
const dayOf = (time: number) => new Date(time).toISOString().slice(0, 10);

export const statsPath = (env: NodeJS.ProcessEnv = process.env) =>
  join(env.PASEO_HOME || join(homedir(), ".paseo"), "plugin-data", "hs-prompts", "suggestion-stats.json");

/** Counts per UTC day, and nothing else: no text, agent or project. */
export function createStats(path: string, now: () => number = Date.now) {
  let queue: Promise<unknown> = Promise.resolve();
  const serialize = <T>(operation: () => Promise<T>): Promise<T> => {
    const result = queue.then(operation, operation);
    queue = result.catch(() => undefined);
    return result;
  };
  const load = async (): Promise<Record<string, SuggestionStats>> => {
    try {
      const days = (JSON.parse(await readFile(path, "utf8")) as { days?: Record<string, unknown> }).days ?? {};
      return Object.fromEntries(Object.entries(days).flatMap(([day, value]) => {
        const parsed = statsSchema.safeParse(value);
        return parsed.success ? [[day, parsed.data]] : [];
      }));
    } catch {
      // Missing or damaged counts only cost the counts.
      return {};
    }
  };
  const since = (days: number) => dayOf(now() - (days - 1) * 86_400_000);
  return {
    count: (change: Partial<SuggestionStats>) => serialize(async () => {
      const days = Object.fromEntries(Object.entries(await load()).filter(([day]) => day >= since(KEEP_DAYS)));
      const today = (days[dayOf(now())] ??= zero());
      for (const [key, value] of Object.entries(change)) today[key as keyof SuggestionStats] += value;
      await mkdir(dirname(path), { recursive: true });
      await writeFile(`${path}.tmp`, JSON.stringify({ days }), { mode: 0o600 });
      await rename(`${path}.tmp`, path);
    }),
    total: (days: number) => serialize(async () => {
      const total = zero();
      for (const [day, value] of Object.entries(await load())) {
        if (day < since(days)) continue;
        for (const key of Object.keys(total) as (keyof SuggestionStats)[]) total[key] += value[key];
      }
      return total;
    }),
  };
}
