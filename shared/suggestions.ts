import { defineRpc, defineSubscription } from "@getpaseo/plugin";
import { z } from "zod";

/** Suggested next prompts for one agent, best first. */
export const suggestionSetSchema = z.object({ id: z.string(), items: z.array(z.string()).min(1).max(3) });
export type SuggestionSet = z.infer<typeof suggestionSetSchema>;

/** Pushes every agent's current suggestions, now and after each change. */
export const watchSuggestions = defineSubscription({
  name: "suggestions.watch",
  input: z.object({}),
  event: z.object({ agents: z.record(z.string(), suggestionSetSchema) }),
});

const agent = z.object({ agentId: z.string().min(1) });
/** Counts an accepted suggestion and takes the set away. */
export const useSuggestion = defineRpc({ name: "suggestions.use", input: agent.extend({ id: z.string(), text: z.string(), how: z.enum(["button", "tab"]) }), output: z.object({}) });
/** Makes new suggestions now. `found` is false when the model had none. */
export const regenerateSuggestions = defineRpc({ name: "suggestions.regenerate", input: agent, output: z.object({ found: z.boolean() }) });
export const setSessionSuggestions = defineRpc({ name: "suggestions.session", input: agent.extend({ enabled: z.boolean() }), output: z.object({}) });

export const statsSchema = z.object({
  /** Turns that got suggestions. */
  offered: z.number().int(),
  /** Suggestions inserted, by button or key. */
  used: z.number().int(),
  /** Inserted with the key. It was Tab first, and saved counts keep that name. */
  tab: z.number().int(),
  /** Used suggestions that were then sent as they were, or changed first. */
  sentAsIs: z.number().int(),
  changed: z.number().int(),
});
export type SuggestionStats = z.infer<typeof statsSchema>;
export const getSuggestionStats = defineRpc({ name: "suggestions.stats", input: z.object({ days: z.number().int().min(1).max(60) }), output: statsSchema });

/** Agent metadata that turns suggestions off for one session. */
export const SESSION_OFF_KEY = "hs-prompts-suggestions-off";
