import { type PluginComposerPillItemProps, useComposers, useRpc, useTranslation } from "@getpaseo/plugin/client";
import { ComposerPill, useToast } from "@getpaseo/plugin/client/ui";
import { useRef, useState } from "react";
import { setEndingRpc, wantsEnding } from "../shared/ending.ts";
import { onScreen } from "./composer-bridge";
import { messages } from "./messages";

/**
 * Shown while the composer holds a short go-ahead ("ok", "진행해"). A press rewrites the draft into
 * one instruction that states the goal, the finish line and where to stop; it never sends. The pill
 * then turns into the way back until the text is edited. Moved here from hs-dev-band so all
 * composer prompt tools live in HS Prompts.
 */
export function Scope({ agentId }: PluginComposerPillItemProps) {
  const composer = useComposers({ agentId })[0];
  const live = useRef(composer);
  live.current = composer;
  const read = onScreen(agentId, () => live.current);
  const { t } = useTranslation(messages);
  const ask = useRpc(setEndingRpc);
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [swap, setSwap] = useState<{ from: string; to: string } | null>(null);

  const draft = composer?.prompt ?? "";
  if (!composer) return null;

  if (swap && draft === swap.to) {
    return (
      <ComposerPill
        icon="Undo2"
        label={t("undo")}
        title={t("undoTitle")}
        onPress={() => {
          read()?.setPrompt(swap.from);
          setSwap(null);
        }}
      />
    );
  }
  if (!busy && !wantsEnding(draft)) return null;

  const press = async () => {
    setBusy(true);
    try {
      const { text } = await ask({ agentId, draft });
      // Typed on, or sent, while waiting: the box is the person's.
      const now = read();
      if (now?.prompt !== draft) return;
      if (!text) return void toast.show(t("scopeNone"));
      now.setPrompt(text);
      setSwap({ from: draft, to: text });
      await now.focus({ selection: { start: text.length, end: text.length } }).catch(() => {});
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <ComposerPill
      icon="Flag"
      label={busy ? t("scopeWriting") : t("scope")}
      title={t("scopeTitle")}
      disabled={busy}
      onPress={press}
    />
  );
}
