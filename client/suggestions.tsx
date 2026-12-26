import { useAgent, useRpc, useTranslation, type PluginClientContext, type PluginHostProps } from "@getpaseo/plugin/client";
import { Icon, useToast } from "@getpaseo/plugin/client/ui";
import { useState, type ComponentType } from "react";
import { Pressable, Text, View } from "react-native";
import { regenerateSuggestions, SESSION_OFF_KEY, setSessionSuggestions, useSuggestion, watchSuggestions, type SuggestionSet } from "../shared/suggestions";
import { ensureShown, startComposerBridge } from "./composer-bridge";
import { insertVerified } from "./composer-write";
import { useHsSettings } from "./library";
import { messages } from "./messages";
import { createStore } from "./store";
import { errorText, Notice, QuietButton, useHover } from "./ui";

/** Props the picker passes to the suggestions section at the bottom of its popover. */
export type SuggestionSectionProps = { agentId: string; theme: PluginHostProps["theme"]; close(): void };
/** `null` renders nothing, for hosts where suggestions are off. */
export type SuggestionSection = ComponentType<SuggestionSectionProps>;

export type Suggestions = {
  /** The suggestions section shown at the bottom of the prompt popover. */
  Section: SuggestionSection;
  dispose(): void;
};

/**
 * Keeps each agent's suggestions, offers the placeholder on web and desktop, and gives the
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
   * Inserts a suggestion into the composer, then takes it away once the composer holds the text, so
   * a write that does not take never loses it. An empty composer is set whole; a draft gets the text
   * at the cursor. Never sends.
   */
  const accept = async (agentId: string, text: string, how: "button" | "tab"): Promise<boolean> => {
    const set = store.get(agentId);
    if (!set?.items.includes(text) || accepting.has(agentId)) return false;
    accepting.add(agentId);
    try {
      const published = await insertVerified(() => client.composers({ agentId })[0], text);
      // What the user sees decides; Paseo's own report counts only where the page cannot be read.
      if (!ensureShown(agentId, text) && !published) throw new Error(unavailable());
      store.set(agentId, null);
    } finally {
      accepting.delete(agentId);
    }
    client.rpc(useSuggestion, { agentId, id: set.id, text, how }).catch((error: unknown) => console.error("[hs-prompts] Could not count a suggestion", error));
    return true;
  };

  function Section({ agentId, theme, close }: SuggestionSectionProps) {
    const { colors } = theme;
    const { t } = useTranslation(messages);
    const toast = useToast();
    const regenerate = useRpc(regenerateSuggestions);
    const setSession = useRpc(setSessionSuggestions);
    const enabled = useHsSettings()?.suggestions === true;
    const set = store.use(agentId);
    const off = useAgent(agentId)?.metadata[SESSION_OFF_KEY] === true;
    const [state, setState] = useState<"idle" | "busy" | "none">("idle");
    const [overSwitch, setOverSwitch] = useState(false);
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
    const small = theme.fontSize?.sm ?? 12;
    const switchLabel = t(off ? "sessionOn" : "sessionOff");
    const ask = () => attempt(async () => setState((await regenerate({ agentId })).found ? "idle" : "none"));
    return (
      <View testID="hs-prompts-suggestions" style={{ flexShrink: 0, gap: 4, paddingVertical: 6, paddingHorizontal: 6, borderTopWidth: 1, borderColor: colors.border }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingLeft: 8 }}>
          <Icon name="Sparkles" size={13} color={colors.foregroundMuted} />
          {/* The switch is only an icon, so pointing at it says what it does. */}
          <Text numberOfLines={1} style={{ color: overSwitch ? colors.foreground : colors.foregroundMuted, fontSize: small, flex: 1 }}>
            {overSwitch ? switchLabel : t("suggestTitle")}
          </Text>
          {!off && <QuietButton title={t(set ? "regenerate" : "suggest")} label={t(set ? "regenerate" : "suggest")} icon="RefreshCw" size={small} colors={colors} disabled={state === "busy"} onPress={() => void ask()} />}
          <QuietButton
            label={switchLabel}
            icon={off ? "Bell" : "BellOff"}
            colors={colors}
            disabled={state === "busy"}
            onHover={setOverSwitch}
            onPress={() => void attempt(async () => { await setSession({ agentId, enabled: off }); setState("idle"); })}
          />
        </View>
        {items.map((text) => (
          <SuggestionRow
            key={text}
            text={text}
            label={t("useSuggestion", { text })}
            theme={theme}
            onPress={() => void attempt(async () => {
              if (!(await accept(agentId, text, "button"))) toast.show(t("suggestionGone"));
              close();
            })}
          />
        ))}
        {(off || state === "busy" || (state === "none" && items.length === 0)) && (
          <View style={{ paddingHorizontal: 8, paddingBottom: 4 }}>
            <Notice text={t(state === "busy" ? "regenerating" : off ? "sessionIsOff" : "noSuggestion")} colors={colors} />
          </View>
        )}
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

function SuggestionRow({ text, label, theme, onPress }: { text: string; label: string; theme: PluginHostProps["theme"]; onPress(): void }) {
  const { colors } = theme;
  const [hovered, hover] = useHover();
  const size = theme.fontSize?.base ?? 13;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      {...hover}
      style={({ pressed }) => ({
        paddingVertical: 7, paddingHorizontal: 10, borderRadius: 8, borderWidth: 1,
        borderColor: hovered || pressed ? colors.foregroundMuted : colors.border, backgroundColor: colors.surface2, opacity: pressed ? 0.7 : 1,
      })}
    >
      <Text numberOfLines={2} style={{ color: colors.foreground, fontSize: size, lineHeight: Math.round(size * 1.4) }}>{text}</Text>
    </Pressable>
  );
}
