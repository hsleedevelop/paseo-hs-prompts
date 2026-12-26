import {
  useAgent,
  useRpc,
  useTranslation,
  type PluginClientContext,
  type PluginComposerPillItemProps,
  type PluginComposerPillPopoverProps,
} from "@getpaseo/plugin/client";
import { ComposerPill, Icon, useToast } from "@getpaseo/plugin/client/ui";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { regenerateSuggestions, SESSION_OFF_KEY, setSessionSuggestions, useSuggestion, watchSuggestions, type SuggestionSet } from "../shared/suggestions";
import { startComposerBridge } from "./composer-bridge";
import { writePrompt } from "./composer-write";
import { useHsSettings } from "./library";
import { messages } from "./messages";
import { createStore } from "./store";
import { Button, errorText, Notice } from "./ui";

const LABEL_CHARS = 28;

/** Suggestion buttons above the composer, and the Tab placeholder on web and desktop. */
export function contributeSuggestions(client: PluginClientContext): () => void {
  const store = createStore<SuggestionSet>();
  let agents: string[] = [];
  const unavailable = () => client.i18n.t(messages, "noComposer");

  /** Inserts a suggestion, unless a newer turn took it away. Never sends. */
  const accept = async (agentId: string, text: string, how: "button" | "tab"): Promise<boolean> => {
    const set = store.get(agentId);
    if (!set?.items.includes(text)) return false;
    // Taken away first, so a second press cannot insert it twice.
    store.set(agentId, null);
    try {
      await writePrompt(() => client.composers({ agentId })[0], { text, cursor: null, wraps: false }, unavailable());
    } catch (error) {
      store.set(agentId, set);
      throw error;
    }
    client.rpc(useSuggestion, { agentId, id: set.id, text, how }).catch((error: unknown) => console.error("[hs-prompts] Could not count a suggestion", error));
    return true;
  };

  function SuggestionList({ agentId, close, theme, layout }: PluginComposerPillPopoverProps) {
    const { colors } = theme;
    const { t } = useTranslation(messages);
    const toast = useToast();
    const regenerate = useRpc(regenerateSuggestions);
    const setSession = useRpc(setSessionSuggestions);
    const set = store.use(agentId);
    const off = useAgent(agentId)?.metadata[SESSION_OFF_KEY] === true;
    const [state, setState] = useState<"idle" | "busy" | "none">("idle");
    const attempt = async (action: () => Promise<void>) => {
      setState("busy");
      try {
        await action();
      } catch (error) {
        setState("idle");
        toast.error(errorText(error));
      }
    };
    return (
      <View testID="hs-prompts-suggestions" style={{ width: layout.compact ? "100%" : 320, gap: 8 }}>
        <Text style={{ color: colors.foreground, fontSize: 13, fontWeight: "600" }}>{t("suggestTitle")}</Text>
        {(set?.items ?? []).map((text) => (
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
            <Icon name="Sparkles" size={13} color={colors.accent} />
            <Text style={{ color: colors.foreground, fontSize: 13, lineHeight: 18, flex: 1 }}>{text}</Text>
          </Pressable>
        ))}
        {off && <Notice text={t("sessionIsOff")} colors={colors} />}
        {state === "busy" && <Notice text={t("regenerating")} colors={colors} />}
        {state === "none" && !set && <Notice text={t("noSuggestion")} colors={colors} />}
        <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", gap: 8 }}>
          <Button
            title={t(off ? "sessionOn" : "sessionOff")}
            icon={off ? "Bell" : "BellOff"}
            colors={colors}
            disabled={state === "busy"}
            onPress={() => void attempt(async () => { await setSession({ agentId, enabled: off }); setState("idle"); })}
          />
          <Button
            title={t(set ? "regenerate" : "suggest")}
            icon="RefreshCw"
            colors={colors}
            disabled={state === "busy"}
            onPress={() => void attempt(async () => setState((await regenerate({ agentId })).found ? "idle" : "none"))}
          />
        </View>
      </View>
    );
  }

  /** Inserts the best suggestion. */
  function TopSuggestion({ agentId }: PluginComposerPillItemProps) {
    const { t } = useTranslation(messages);
    const toast = useToast();
    const text = store.use(agentId)?.items[0];
    if (!text) return null;
    return (
      <ComposerPill
        icon="Sparkles"
        label={text.length > LABEL_CHARS ? `${text.slice(0, LABEL_CHARS - 1)}…` : text}
        title={t("useSuggestion", { text })}
        onPress={() => accept(agentId, text, "button").then(() => undefined, (error: unknown) => toast.error(errorText(error)))}
      />
    );
  }

  /** Opens the other suggestions and the session's switch. */
  function MoreSuggestions({ agentId, openPopover }: PluginComposerPillItemProps) {
    const { t } = useTranslation(messages);
    const enabled = useHsSettings()?.suggestions === true;
    const more = (store.use(agentId)?.items.length ?? 0) - 1;
    if (!enabled) return null;
    return <ComposerPill icon="Lightbulb" label={more > 0 ? `${t("suggest")} +${more}` : t("suggest")} title={t("suggestTitle")} onPress={() => openPopover(SuggestionList)} />;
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
  const title = messages.message("suggestTitle");
  const removers = [
    client.addComposerPillItem({ id: "suggestion", title, Component: TopSuggestion }),
    client.addComposerPillItem({ id: "suggestions", title, Component: MoreSuggestions }),
  ];
  return () => {
    for (const remove of removers) remove();
    stopBridge();
    void subscription.release();
    store.clear();
  };
}
