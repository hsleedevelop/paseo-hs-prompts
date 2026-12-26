import { useAgent, useRpc, useTranslation, type PluginClientContext } from "@getpaseo/plugin/client";
import { Icon, useToast } from "@getpaseo/plugin/client/ui";
import { useState, type ComponentType } from "react";
import { Pressable, Text, View } from "react-native";
import { regenerateSuggestions, SESSION_OFF_KEY, setSessionSuggestions, useSuggestion, watchSuggestions, type SuggestionSet } from "../shared/suggestions";
import { startComposerBridge } from "./composer-bridge";
import { insertVerified } from "./composer-write";
import { useHsSettings } from "./library";
import { messages } from "./messages";
import { createStore } from "./store";
import { Button, errorText, Notice, type Colors } from "./ui";

/** Props the picker passes to the suggestions section at the top of its popover. */
export type SuggestionSectionProps = { agentId: string; colors: Colors; close(): void };
/** `null` renders nothing, for hosts where suggestions are off. */
export type SuggestionSection = ComponentType<SuggestionSectionProps>;

export type Suggestions = {
  /** The suggestions section shown at the top of the prompt popover. */
  Section: SuggestionSection;
  dispose(): void;
};

/**
 * Keeps each agent's suggestions, offers the Tab placeholder on web and desktop, and gives the
 * prompt popover a section to show them in. There is no separate suggestion pill: one HS Prompts
 * button opens everything.
 */
export function createSuggestions(client: PluginClientContext): Suggestions {
  const store = createStore<SuggestionSet>();
  let agents: string[] = [];
  const unavailable = () => client.i18n.t(messages, "noComposer");

  /** One accept at a time per agent, so a fast double press cannot insert twice. */
  const accepting = new Set<string>();

  /**
   * Inserts a suggestion into the composer, then takes it away. The insert comes first on purpose:
   * removing it first re-renders this section and the placeholder, and that left the following
   * `insertText` a no-op in the app (the suggestion vanished with nothing inserted). An empty
   * composer is set whole, which is more reliable than inserting at a cursor; a draft gets the text
   * at the cursor. The suggestion is kept, not lost, when the write does not take. Never sends.
   */
  const accept = async (agentId: string, text: string, how: "button" | "tab"): Promise<boolean> => {
    const set = store.get(agentId);
    if (!set?.items.includes(text) || accepting.has(agentId)) return false;
    accepting.add(agentId);
    try {
      // Insert first, then take the suggestion away only once the composer holds it.
      if (!(await insertVerified(() => client.composers({ agentId })[0], text))) throw new Error(unavailable());
      store.set(agentId, null);
    } finally {
      accepting.delete(agentId);
    }
    client.rpc(useSuggestion, { agentId, id: set.id, text, how }).catch((error: unknown) => console.error("[hs-prompts] Could not count a suggestion", error));
    return true;
  };

  function Section({ agentId, colors, close }: SuggestionSectionProps) {
    const { t } = useTranslation(messages);
    const toast = useToast();
    const regenerate = useRpc(regenerateSuggestions);
    const setSession = useRpc(setSessionSuggestions);
    const enabled = useHsSettings()?.suggestions === true;
    const set = store.use(agentId);
    const off = useAgent(agentId)?.metadata[SESSION_OFF_KEY] === true;
    const [state, setState] = useState<"idle" | "busy" | "none">("idle");
    if (!enabled) return null;
    const attempt = async (action: () => Promise<void>) => {
      setState("busy");
      try {
        await action();
      } catch (error) {
        setState("idle");
        toast.error(errorText(error));
      }
    };
    const items = set?.items ?? [];
    return (
      <View testID="hs-prompts-suggestions" style={{ gap: 6, paddingTop: 8, borderTopWidth: 1, borderColor: colors.border }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Icon name="Sparkles" size={13} color={colors.accent} />
          <Text style={{ color: colors.foreground, fontSize: 13, fontWeight: "600", flex: 1 }}>{t("suggestTitle")}</Text>
        </View>
        {items.map((text) => (
          <Pressable
            key={text}
            accessibilityRole="button"
            accessibilityLabel={t("useSuggestion", { text })}
            onPress={() => void attempt(async () => {
              if (!(await accept(agentId, text, "button"))) toast.show(t("suggestionGone"));
              close();
            })}
            style={({ pressed }) => ({ flexDirection: "row", gap: 8, padding: 8, borderRadius: 6, backgroundColor: pressed ? colors.surface2 : "transparent" })}
          >
            <Text style={{ color: colors.foreground, fontSize: 13, lineHeight: 18, flex: 1 }}>{text}</Text>
          </Pressable>
        ))}
        {off && <Notice text={t("sessionIsOff")} colors={colors} />}
        {state === "busy" && <Notice text={t("regenerating")} colors={colors} />}
        {state === "none" && items.length === 0 && <Notice text={t("noSuggestion")} colors={colors} />}
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {!off && (
            <Button
              title={t(set ? "regenerate" : "suggest")}
              icon="RefreshCw"
              colors={colors}
              disabled={state === "busy"}
              onPress={() => void attempt(async () => setState((await regenerate({ agentId })).found ? "idle" : "none"))}
            />
          )}
          <Button
            title={t(off ? "sessionOn" : "sessionOff")}
            icon={off ? "Bell" : "BellOff"}
            colors={colors}
            disabled={state === "busy"}
            onPress={() => void attempt(async () => { await setSession({ agentId, enabled: off }); setState("idle"); })}
          />
        </View>
      </View>
    );
  }

  const subscription = client.subscribe(watchSuggestions, {}, ({ agents: next }) => {
    for (const agentId of agents) if (!next[agentId]) store.set(agentId, null);
    agents = Object.keys(next);
    for (const agentId of agents) if (store.get(agentId)?.id !== next[agentId]!.id) store.set(agentId, next[agentId]!);
  }, { onClosed: ({ error }) => error && console.error("[hs-prompts] Suggestions stopped", error) });
  const stopBridge = startComposerBridge({
    get: (agentId) => store.get(agentId)?.items[0],
    subscribe: store.subscribe,
    accept: (agentId, text) => void accept(agentId, text, "tab").catch((error: unknown) => console.error("[hs-prompts] Could not insert a suggestion", error)),
  });
  return {
    Section,
    dispose() {
      stopBridge();
      void subscription.release();
      store.clear();
    },
  };
}
