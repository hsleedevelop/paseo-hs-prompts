import { randomUUID } from "node:crypto";
import type { HsSettings } from "../../shared/settings.ts";
import type { SuggestionSet, SuggestionStats } from "../../shared/suggestions.ts";
import { parseSuggestions } from "./filter.ts";
import { buildTranscript, userMessages, type TimelineItem } from "./transcript.ts";

export type Timeline = { items: readonly TimelineItem[]; /** Earlier items exist that were not read. */ hasOlder: boolean };
export type EndedTurn = {
  agentId: string;
  provider: string;
  /** Subagents, hidden helpers and sessions with suggestions turned off. */
  excluded: boolean;
  completed: boolean;
  read(): Promise<Timeline>;
};
export type CoordinatorDeps = {
  /** Null while settings load or are invalid: then nothing leaves the host. */
  settings(): HsSettings | null;
  generate(input: { transcript: string; lastMessage: string; avoid: readonly string[]; model: string; timeoutMs: number; signal: AbortSignal }): Promise<string | null>;
  count(change: Partial<SuggestionStats>): void;
  /** Never given conversation or suggestion text. */
  log(message: string): void;
};

/** Model runs at once across all agents; each one is a `claude` process. */
const MAX_RUNS = 2;
const RUN_TIMEOUT_MS = 20_000;
/** A suggestion that waited longer than this for a free run would come too late. */
const MAX_WAIT_MS = 15_000;

type Listener = (agents: Record<string, SuggestionSet>) => void;

/** Holds each agent's suggestions, in memory only, and makes new ones after a turn. */
export function createCoordinator(deps: CoordinatorDeps) {
  const sets = new Map<string, SuggestionSet>();
  const running = new Map<string, AbortController>();
  /** The text last accepted for an agent, until its next turn shows what was sent. */
  const accepted = new Map<string, string>();
  /** The set last counted as used for an agent: trying several of one set is one use. */
  const counted = new Map<string, string>();
  const listeners = new Set<Listener>();
  const slots = createSlots(MAX_RUNS);

  const publish = () => {
    for (const listener of [...listeners]) listener(Object.fromEntries(sets));
  };
  const clear = (agentId: string) => {
    running.get(agentId)?.abort();
    running.delete(agentId);
    if (sets.delete(agentId)) publish();
  };
  const allowed = (provider: string) => {
    const settings = deps.settings();
    return settings?.suggestions && (settings.providers.length === 0 || settings.providers.includes(provider)) ? settings : null;
  };

  async function suggest(agentId: string, provider: string, timeline: Timeline, avoid: readonly string[]): Promise<boolean> {
    const transcript = buildTranscript(timeline.items);
    if (!transcript) return false;
    // What is shown stays until there is something to replace it.
    running.get(agentId)?.abort();
    const controller = new AbortController();
    running.set(agentId, controller);
    const release = await slots.acquire(controller.signal, MAX_WAIT_MS);
    if (!release) return false;
    try {
      // Read again: turning suggestions off while this waited applies to it.
      const settings = allowed(provider);
      if (!settings || controller.signal.aborted) return false;
      const reply = await deps.generate({ transcript, lastMessage: userMessages(timeline.items).at(-1) ?? "", avoid, model: settings.model, timeoutMs: RUN_TIMEOUT_MS, signal: controller.signal });
      if (reply === null || running.get(agentId) !== controller) return false;
      const items = parseSuggestions(reply, avoid);
      if (items.length === 0) return false;
      sets.set(agentId, { id: randomUUID(), items });
      deps.count({ offered: 1 });
      publish();
      return true;
    } finally {
      release();
      if (running.get(agentId) === controller) running.delete(agentId);
    }
  }

  return {
    /** Safe to leave running: failures are logged. */
    async turnEnded(turn: EndedTurn): Promise<void> {
      const { agentId, provider } = turn;
      const used = accepted.get(agentId);
      accepted.delete(agentId);
      // The turn's start cleared older ones, so these were asked for during it. They stay until the
      // user sends the next message.
      const asked = sets.has(agentId) || running.has(agentId);
      const eligible = !asked && !turn.excluded && turn.completed && allowed(provider) !== null;
      if (!eligible && used === undefined) return;
      try {
        const timeline = await turn.read();
        const messages = userMessages(timeline.items);
        if (used !== undefined) deps.count(messages.at(-1)?.trim() === used ? { sentAsIs: 1 } : { changed: 1 });
        // The first exchange says too little about what comes next.
        if (eligible && (timeline.hasOlder || messages.length >= 2)) await suggest(agentId, provider, timeline, []);
      } catch (error) {
        deps.log(`No suggestions for agent ${agentId}: ${error instanceof Error ? error.message : String(error)}`);
      }
    },
    /** A turn started, or the agent closed: what was suggested no longer applies. */
    invalidate: clear,
    async regenerate(agentId: string, provider: string, read: () => Promise<Timeline>): Promise<boolean> {
      if (!allowed(provider)) throw new Error("Suggestions are off for this agent.");
      const previous = sets.get(agentId)?.items ?? [];
      return suggest(agentId, provider, await read(), previous);
    },
    use(agentId: string, id: string, text: string, how: "button" | "tab") {
      const set = sets.get(agentId);
      // A new turn or other suggestions replaced it.
      if (set?.id !== id || !set.items.includes(text)) return;
      accepted.set(agentId, text);
      if (counted.get(agentId) === id) return;
      counted.set(agentId, id);
      deps.count({ used: 1, ...(how === "tab" && { tab: 1 }) });
    },
    clearAll() {
      for (const agentId of new Set([...sets.keys(), ...running.keys()])) clear(agentId);
    },
    watch(listener: Listener): () => void {
      listeners.add(listener);
      listener(Object.fromEntries(sets));
      return () => void listeners.delete(listener);
    },
    dispose() {
      for (const controller of running.values()) controller.abort();
      running.clear();
      sets.clear();
      listeners.clear();
    },
  };
}

type Release = () => void;

/** Hands out a fixed number of slots; waiters get them in order and give up on abort or timeout. */
function createSlots(limit: number) {
  let free = limit;
  const waiters: Array<() => void> = [];
  const release = () => {
    const next = waiters.shift();
    if (next) next();
    else free += 1;
  };
  return {
    acquire(signal: AbortSignal, waitMs: number): Promise<Release | null> {
      if (signal.aborted) return Promise.resolve(null);
      if (free > 0) {
        free -= 1;
        return Promise.resolve(release);
      }
      return new Promise((resolve) => {
        const settle = (value: Release | null) => {
          clearTimeout(timer);
          signal.removeEventListener("abort", giveUp);
          const index = waiters.indexOf(grant);
          if (index >= 0) waiters.splice(index, 1);
          resolve(value);
        };
        const grant = () => settle(release);
        const giveUp = () => settle(null);
        const timer = setTimeout(giveUp, waitMs);
        signal.addEventListener("abort", giveUp, { once: true });
        waiters.push(grant);
      });
    },
  };
}
