import type { PluginHandlerContext, PluginServerContext } from "@getpaseo/plugin/server";
import { hsSettings, type HsSettings } from "../../shared/settings";
import * as rpc from "../../shared/suggestions";
import { askClaude } from "./claude";
import { createCoordinator, type Timeline } from "./coordinator";
import { createStats, statsPath } from "./stats";
import type { TimelineItem } from "./transcript";

/** Enough entries for the transcript's budget. */
const RECENT_ENTRIES = 60;

const log = (message: string) => console.error(`[hs-prompts] ${message}`);

async function readTimeline(paseo: PluginHandlerContext["paseo"], agentId: string): Promise<Timeline> {
  const page = await paseo.agents.ref(agentId).timeline.refetch({ direction: "tail", limit: RECENT_ENTRIES });
  return { items: page.entries.map(({ item }) => item as TimelineItem), hasOlder: page.hasOlder };
}

/** Suggests next prompts after a turn. Off until the host's settings turn it on. */
export function contributeSuggestions(server: PluginServerContext, settings: ReturnType<typeof server.registerSettings<typeof hsSettings.schema>>) {
  let current: HsSettings | null = null;
  const stats = createStats(statsPath());
  const coordinator = createCoordinator({
    settings: () => current,
    generate: askClaude,
    count: (change) => void stats.count(change).catch((error: unknown) => log(`Could not save suggestion counts: ${String(error)}`)),
    log,
  });
  const apply = (state: Awaited<ReturnType<typeof settings.read>>) => {
    current = state.status === "ready" ? state.values : null;
    if (!current?.suggestions) coordinator.clearAll();
  };
  let changed = false;
  const stopSettings = settings.subscribe((state) => {
    changed = true;
    apply(state);
  });
  // A save that lands first wins over the initial read.
  settings.read().then((state) => !changed && apply(state), (error: unknown) => log(`Could not read settings: ${String(error)}`));

  const removers = [
    server.addHook("agent.turn.after", async ({ agent, outcome }, { paseo }) => {
      // Not awaited: a slow model must not outlive the hook's 30 second limit.
      void coordinator.turnEnded({
        agentId: agent.id,
        provider: agent.provider,
        excluded: agent.parentAgentId !== null || agent.background || agent.metadata[rpc.SESSION_OFF_KEY] === true,
        completed: outcome.kind === "completed",
        read: () => readTimeline(paseo, agent.id),
      });
    }),
    server.addHook("agent.turn.before", async ({ agent }) => coordinator.invalidate(agent.id)),
    server.addHook("agent.close.after", async ({ agent }) => coordinator.invalidate(agent.id)),
    server.addHook("agent.archive.after", async ({ agent }) => coordinator.invalidate(agent.id)),
  ];

  server.handle(rpc.watchSuggestions, (_input, { push }) => coordinator.watch((agents) => void push({ agents }).catch(() => undefined)));
  server.handle(rpc.useSuggestion, ({ agentId, id, text, how }) => {
    coordinator.use(agentId, id, text, how);
    return {};
  });
  server.handle(rpc.regenerateSuggestions, async ({ agentId }, { paseo }) => {
    const agent = paseo.agents.ref(agentId);
    await agent.refresh();
    const provider = agent.current()?.provider;
    if (!provider) throw new Error("This agent is not available.");
    return { found: await coordinator.regenerate(agentId, provider, () => readTimeline(paseo, agentId)) };
  });
  server.handle(rpc.setSessionSuggestions, async ({ agentId, enabled }, { paseo }) => {
    await paseo.agents.ref(agentId).setMetadata({ [rpc.SESSION_OFF_KEY]: enabled ? null : true });
    if (!enabled) coordinator.invalidate(agentId);
    return {};
  });
  server.handle(rpc.getSuggestionStats, ({ days }) => stats.total(days));

  return () => {
    for (const remove of removers) remove();
    stopSettings();
    coordinator.dispose();
  };
}
