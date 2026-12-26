import {
  useComposers,
  usePaseo,
  useRpc,
  useTranslation,
  type PluginComposerPillItemProps,
  type PluginComposerPillPopoverProps,
} from "@getpaseo/plugin/client";
import { ComposerPill, Icon, ScrollView, TextInput, useToast } from "@getpaseo/plugin/client/ui";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { listPrompts, type Prompt } from "../shared/prompts";
import { previewOf, searchPrompts, sortPrompts } from "../shared/search";
import { fillTemplate, parseVariables } from "../shared/templates";
import { createSingleFlight, defaultAction, insertPrompt, type PromptAction } from "./composer-write";
import { messages } from "./messages";
import { inputStyle, VariableForm } from "./variable-form";

/** Blue in every theme, so sending always stands apart from the row, which only inserts. */
const SEND_BLUE = "#2563eb";
const SEND_BLUE_ACTIVE = "#60a5fa";

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** The pill above a running agent's composer. */
export function PromptPill({ openPopover }: PluginComposerPillItemProps) {
  const { t } = useTranslation(messages);
  return <ComposerPill icon="TextCursorInput" label={t("prompts")} title={t("open")} onPress={() => openPopover(PromptPicker)} />;
}

/** Pressing a row inserts the prompt; the send icon beside it sends the prompt on its own. */
function PromptPicker({ agentId, close, theme, layout }: PluginComposerPillPopoverProps) {
  const { colors } = theme;
  const { t } = useTranslation(messages);
  const paseo = usePaseo();
  const toast = useToast();
  const composer = useComposers({ agentId })[0];
  const list = useRpc(listPrompts);
  const library = useQuery({ queryKey: ["hs-prompts", "list"], queryFn: () => list({}) });
  const [query, setQuery] = useState("");
  const [filling, setFilling] = useState<{ prompt: Prompt; action: PromptAction } | null>(null);
  const [busy, setBusy] = useState(false);
  /** The prompt being sent from its icon, which stays highlighted until the send settles. */
  const [sendingId, setSendingId] = useState<string | null>(null);
  const [once] = useState(createSingleFlight);

  const run = async (prompt: Prompt, action: PromptAction, text: string) => {
    setBusy(true);
    if (action === "send") setSendingId(prompt.id);
    try {
      await once(async () => {
        if (action === "insert") {
          await insertPrompt(composer, text, t("noComposer"));
        } else {
          await paseo.agents.ref(agentId).send(text);
          toast.show(t("sent", { title: prompt.title }), { variant: "success" });
        }
        close();
      });
    } catch (error) {
      toast.error(errorText(error));
    } finally {
      setBusy(false);
      setSendingId(null);
    }
  };
  const choose = (prompt: Prompt, action: PromptAction) => {
    if (parseVariables(prompt.content).length > 0) setFilling({ prompt, action });
    // Also turns an escaped `\{{ name }}` into literal braces.
    else void run(prompt, action, fillTemplate(prompt.content, {}));
  };

  const width = layout.compact ? ("100%" as const) : 320;
  const muted = { color: colors.foregroundMuted, fontSize: 12 };
  if (filling) {
    return (
      <View testID="hs-prompts-picker" style={{ width, gap: 10 }}>
        <Text style={{ color: colors.foreground, fontSize: 13, fontWeight: "600" }}>{filling.prompt.title}</Text>
        <VariableForm
          content={filling.prompt.content}
          colors={colors}
          action={filling.action}
          busy={busy}
          onBack={() => setFilling(null)}
          onSubmit={(text) => void run(filling.prompt, filling.action, text)}
        />
      </View>
    );
  }

  const prompts = library.data ? sortPrompts(library.data.prompts) : [];
  const shown = searchPrompts(prompts, query);
  const rows = shown.map((prompt) => {
    const action = defaultAction(prompt, true);
    return (
      <View key={prompt.id} style={{ flexDirection: "row", alignItems: "center" }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t(action === "send" ? "sendNamed" : "insertNamed", { title: prompt.title })}
          disabled={busy}
          onPress={() => choose(prompt, action)}
          style={({ pressed }) => ({
            flex: 1,
            minWidth: 0,
            gap: 2,
            paddingVertical: 7,
            paddingHorizontal: 8,
            borderRadius: 6,
            backgroundColor: pressed ? colors.surface2 : "transparent",
          })}
        >
          <Text numberOfLines={1} style={{ color: colors.foreground, fontSize: 13, fontWeight: "600" }}>{prompt.title}</Text>
          <Text numberOfLines={2} style={{ ...muted, lineHeight: 16 }}>{previewOf(prompt)}</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("sendNamed", { title: prompt.title })}
          disabled={busy}
          onPress={() => choose(prompt, "send")}
          hitSlop={8}
          style={({ pressed }) => {
            const active = pressed || sendingId === prompt.id;
            return {
              width: 30,
              height: 30,
              marginHorizontal: 8,
              alignItems: "center",
              justifyContent: "center",
              borderRadius: 8,
              borderWidth: 2,
              borderColor: active ? "#ffffff" : SEND_BLUE,
              backgroundColor: active ? SEND_BLUE_ACTIVE : SEND_BLUE,
              transform: [{ scale: active ? 0.92 : 1 }],
            };
          }}
        >
          <Icon name="Send" size={14} color="#ffffff" />
        </Pressable>
      </View>
    );
  });

  return (
    <View testID="hs-prompts-picker" style={{ width, minHeight: 0, flexShrink: 1, gap: 8 }}>
      <TextInput
        accessibilityLabel={t("search")}
        placeholder={t("search")}
        placeholderTextColor={colors.foregroundMuted}
        value={query}
        onChangeText={setQuery}
        // On a phone the keyboard would cover the list as the sheet opens.
        autoFocus={!layout.compact}
        autoCapitalize="none"
        autoCorrect={false}
        style={inputStyle(colors)}
      />
      {library.isPending && <Text style={muted}>{t("loading")}</Text>}
      {library.error && <Text style={{ ...muted, color: colors.statusDanger }}>{errorText(library.error)}</Text>}
      {library.data && shown.length === 0 && <Text style={muted}>{t(prompts.length === 0 ? "empty" : "noMatch")}</Text>}
      {/* A compact sheet scrolls and sizes itself to its content; a nested ScrollView would shrink it. */}
      {layout.compact ? (
        <View>{rows}</View>
      ) : (
        <ScrollView keyboardShouldPersistTaps="handled" style={{ maxHeight: 360, flexGrow: 0, flexShrink: 1 }}>{rows}</ScrollView>
      )}
      {library.data && library.data.skipped.length > 0 && (
        <Text style={{ ...muted, color: colors.statusWarning }}>
          {t("skipped", { names: library.data.skipped.map(({ id, reason }) => `${id} (${reason})`).join(", ") })}
        </Text>
      )}
    </View>
  );
}
