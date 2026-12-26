import {
  useComposers,
  useTranslation,
  type PluginComposerPillItemProps,
  type PluginComposerPillPopoverProps,
} from "@getpaseo/plugin/client";
import { ComposerPill, Icon, ScrollView, TextInput } from "@getpaseo/plugin/client/ui";
import { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { Prompt } from "../shared/prompts";
import { previewOf, promptsFor, searchPrompts, sortPrompts } from "../shared/search";
import type { TemplateVariable } from "../shared/templates";
import { defaultAction, undoReplacement, type PromptAction, type Replacement } from "./composer-write";
import { useHsSettings, useLibrary, usePullOnOpen } from "./library";
import { messages } from "./messages";
import type { SuggestionSection } from "./suggestions";
import { Button, errorText, inputStyle, Notice, type Colors } from "./ui";
import { replacements, useAgentPrompts, type Composers } from "./use-prompt";
import { VariableForm } from "./variable-form";

/** Blue in every theme, so sending always stands apart from the row, which only inserts. */
const SEND_BLUE = "#2563eb";
const SEND_BLUE_ACTIVE = "#60a5fa";

type Filling = { prompt: Prompt; action: PromptAction; variables: TemplateVariable[] };

export function createPromptPills(composers: Composers, Suggestions: SuggestionSection) {
  /** Pressing a row inserts the prompt; the send button beside it sends the prompt on its own. */
  function PromptPicker({ agentId, workspaceId, close, openScreen, theme, layout }: PluginComposerPillPopoverProps) {
    const { colors } = theme;
    const { t } = useTranslation(messages);
    const { project, busy, questions, run } = useAgentPrompts(composers, workspaceId, agentId);
    const library = useLibrary();
    usePullOnOpen();
    const [query, setQuery] = useState("");
    const [filling, setFilling] = useState<Filling | null>(null);

    const finish = async (prompt: Prompt, action: PromptAction, answers?: Record<string, string>) => {
      if (await run(prompt, action, answers)) close();
    };
    const choose = (prompt: Prompt, action: PromptAction) => {
      const variables = questions(prompt);
      if (variables.length > 0) setFilling({ prompt, action, variables });
      else void finish(prompt, action);
    };

    const width = layout.compact ? ("100%" as const) : 320;
    if (filling) {
      return (
        <View testID="hs-prompts-picker" style={{ width, gap: 10 }}>
          <Text style={{ color: colors.foreground, fontSize: 13, fontWeight: "600" }}>{filling.prompt.title}</Text>
          <VariableForm
            variables={filling.variables}
            colors={colors}
            action={filling.action}
            busy={busy !== null}
            onBack={() => setFilling(null)}
            onSubmit={(values) => void finish(filling.prompt, filling.action, values)}
          />
        </View>
      );
    }

    const prompts = library.data ? promptsFor(sortPrompts(library.data.prompts), project) : [];
    const shown = searchPrompts(prompts, query);
    const rows = shown.map((prompt) => (
      <PromptRow
        key={prompt.id}
        prompt={prompt}
        colors={colors}
        disabled={busy !== null}
        sending={busy?.id === prompt.id && busy.action === "send"}
        onChoose={(action) => choose(prompt, action)}
      />
    ));
    return (
      <View testID="hs-prompts-picker" style={{ width, minHeight: 0, flexShrink: 1, gap: 8 }}>
        {/* Search fills the row; one Manage button at the top right opens New, edit and settings. */}
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <View style={{ flex: 1, minWidth: 0 }}>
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
          </View>
          <Button title={t("manage")} icon="Settings2" colors={colors} onPress={() => { close(); openScreen({ screenId: "library" }); }} />
        </View>
        {library.isPending && <Notice text={t("loading")} colors={colors} />}
        {library.error && <Notice text={errorText(library.error)} colors={colors} tone="danger" />}
        {library.data && shown.length === 0 && <Notice text={t(prompts.length === 0 ? "empty" : "noMatch")} colors={colors} />}
        {/* A compact sheet scrolls and sizes itself to its content; a nested ScrollView would shrink it. */}
        {layout.compact ? (
          <View>{rows}</View>
        ) : (
          <ScrollView keyboardShouldPersistTaps="handled" style={{ maxHeight: 360, flexGrow: 0, flexShrink: 1 }}>{rows}</ScrollView>
        )}
        {library.data && library.data.skipped.length > 0 && (
          <Notice text={t("skipped", { names: library.data.skipped.map(({ id, reason }) => `${id} (${reason})`).join(", ") })} colors={colors} tone="warning" />
        )}
        {/* Suggestions sit at the bottom, below the saved prompts. */}
        <Suggestions agentId={agentId} colors={colors} close={close} />
      </View>
    );
  }

  function PromptPill({ openPopover }: PluginComposerPillItemProps) {
    const { t } = useTranslation(messages);
    return <ComposerPill icon="TextCursorInput" label={t("prompts")} title={t("open")} onPress={() => openPopover(PromptPicker)} />;
  }

  /** The nth pinned prompt as its own button, when the host's settings ask for it. */
  function createPinnedPill(index: number) {
    const PinnedPrompt = ({ agentId, workspaceId, openPopover }: PluginComposerPillItemProps) => {
      const { t } = useTranslation(messages);
      const { project, busy, questions, run } = useAgentPrompts(composers, workspaceId, agentId);
      const library = useLibrary();
      const pinned = library.data ? promptsFor(sortPrompts(library.data.prompts), project).filter(({ options }) => options.pin !== null) : [];
      const prompt = pinned[index];
      if (!prompt) return null;
      const action = defaultAction(prompt.options, true);
      return (
        <ComposerPill
          icon={action === "send" ? "Send" : "Pin"}
          label={prompt.title.length > 24 ? `${prompt.title.slice(0, 23)}…` : prompt.title}
          title={t(action === "send" ? "sendNamed" : "insertNamed", { title: prompt.title })}
          disabled={busy !== null}
          onPress={() => {
            // The list has the form for variables.
            if (questions(prompt).length > 0) openPopover(PromptPicker);
            else return run(prompt, action).then(() => undefined);
          }}
        />
      );
    };
    return (props: PluginComposerPillItemProps) => (useHsSettings()?.pinnedButtons ? <PinnedPrompt {...props} /> : null);
  }

  function UndoButton({ agentId, replacement }: { agentId: string; replacement: Replacement }) {
    const { t } = useTranslation(messages);
    const prompt = useComposers({ agentId })[0]?.prompt;
    // Any edit means the user moved on; the draft is no longer offered back.
    const stale = prompt !== undefined && prompt !== replacement.after;
    const [armed, setArmed] = useState(false);
    useEffect(() => {
      if (!stale) setArmed(true);
      else if (armed) replacements.set(agentId, null);
    }, [agentId, armed, stale]);
    if (stale) return null;
    return (
      <ComposerPill
        icon="Undo2"
        label={t("undo")}
        title={t("undoTitle")}
        onPress={async () => {
          await undoReplacement(() => composers({ agentId })[0], replacement);
          replacements.set(agentId, null);
        }}
      />
    );
  }

  function UndoPill({ agentId }: PluginComposerPillItemProps) {
    const replacement = replacements.use(agentId);
    return replacement ? <UndoButton key={replacement.after} agentId={agentId} replacement={replacement} /> : null;
  }

  return { PromptPill, UndoPill, createPinnedPill };
}

function PromptRow(props: { prompt: Prompt; colors: Colors; disabled: boolean; sending: boolean; onChoose(action: PromptAction): void }) {
  const { prompt, colors, disabled, sending, onChoose } = props;
  const { t } = useTranslation(messages);
  const action = defaultAction(prompt.options, true);
  return (
    <View style={{ flexDirection: "row", alignItems: "center" }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t(action === "send" ? "sendNamed" : "insertNamed", { title: prompt.title })}
        disabled={disabled}
        onPress={() => onChoose(action)}
        style={({ pressed }) => ({
          flex: 1, minWidth: 0, gap: 2, paddingVertical: 7, paddingHorizontal: 8, borderRadius: 6,
          backgroundColor: pressed ? colors.surface2 : "transparent",
        })}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
          {prompt.options.pin !== null && <Icon name="Pin" size={11} color={colors.foregroundMuted} />}
          <Text numberOfLines={1} style={{ color: colors.foreground, fontSize: 13, fontWeight: "600", flexShrink: 1 }}>{prompt.title}</Text>
        </View>
        <Text numberOfLines={2} style={{ color: colors.foregroundMuted, fontSize: 12, lineHeight: 16 }}>{previewOf(prompt)}</Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("sendNamed", { title: prompt.title })}
        disabled={disabled}
        onPress={() => onChoose("send")}
        hitSlop={8}
        style={({ pressed }) => {
          const active = pressed || sending;
          return {
            width: 30, height: 30, marginHorizontal: 8, alignItems: "center", justifyContent: "center", borderRadius: 8, borderWidth: 2,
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
}
