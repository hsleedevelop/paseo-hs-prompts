import {
  useComposers,
  useTranslation,
  type PluginComposerPillItemProps,
  type PluginComposerPillPopoverProps,
  type PluginHostProps,
} from "@getpaseo/plugin/client";
import { ComposerPill, Icon, ScrollView, TextInput } from "@getpaseo/plugin/client/ui";
import { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { Prompt } from "../shared/prompts";
import { previewOf, promptsFor, searchPrompts, sortPrompts } from "../shared/search";
import type { TemplateVariable } from "../shared/templates";
import { onScreen } from "./composer-bridge";
import { defaultAction, undoReplacement, type PromptAction, type Replacement } from "./composer-write";
import { useHsSettings, useLibrary, usePullOnOpen } from "./library";
import { messages } from "./messages";
import type { SuggestionSection } from "./suggestions";
import { errorText, Notice, QuietButton, useHover } from "./ui";
import { replacements, useAgentPrompts, type Composers } from "./use-prompt";
import { VariableForm } from "./variable-form";

/** Blue in every theme, so sending always stands apart from the row, which only inserts. */
const SEND_BLUE = "#2563eb";
const SEND_BLUE_ACTIVE = "#60a5fa";
/** At rest, so a column of send buttons does not outweigh the prompts. */
const SEND_BLUE_GLYPH = "#3b82f6";
const SEND_BLUE_TINT = "rgba(59, 130, 246, 0.14)";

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

    const width = layout.compact ? ("100%" as const) : 360;
    const base = theme.fontSize?.base ?? 13;
    if (filling) {
      return (
        <View testID="hs-prompts-picker" style={{ width, gap: 10, padding: 12 }}>
          <Text style={{ color: colors.foreground, fontSize: base, fontWeight: "600" }}>{filling.prompt.title}</Text>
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
        theme={theme}
        disabled={busy !== null}
        sending={busy?.id === prompt.id && busy.action === "send"}
        onChoose={(action) => choose(prompt, action)}
      />
    ));
    const notes = [
      library.isPending && <Notice key="loading" text={t("loading")} colors={colors} />,
      library.error && <Notice key="error" text={errorText(library.error)} colors={colors} tone="danger" />,
      library.data && shown.length === 0 && <Notice key="empty" text={t(prompts.length === 0 ? "empty" : "noMatch")} colors={colors} />,
      library.data && library.data.skipped.length > 0 && (
        <Notice key="skipped" text={t("skipped", { names: library.data.skipped.map(({ id, reason }) => `${id} (${reason})`).join(", ") })} colors={colors} tone="warning" />
      ),
    ].filter(Boolean);
    // Paseo's popover has no padding of its own, so each of the three sections brings its own.
    return (
      <View testID="hs-prompts-picker" style={{ width, minHeight: 0, flexShrink: 1 }}>
        {/* Search fills the row; one Manage button at the top right opens New, edit and settings. */}
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexShrink: 0, paddingVertical: 6, paddingLeft: 14, paddingRight: 6, borderBottomWidth: 1, borderColor: colors.border }}>
          <Icon name="Search" size={14} color={colors.foregroundMuted} />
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
              style={{ color: colors.foreground, fontSize: base, paddingVertical: 6, paddingHorizontal: 0, borderWidth: 0, outlineWidth: 0, backgroundColor: "transparent", minWidth: 0 }}
            />
          </View>
          <QuietButton title={t("manage")} label={t("manage")} icon="Settings2" size={theme.fontSize?.sm ?? 12} colors={colors} onPress={() => { close(); openScreen({ screenId: "library" }); }} />
        </View>
        {notes.length > 0 && <View style={{ flexShrink: 0, gap: 6, paddingVertical: 10, paddingHorizontal: 14 }}>{notes}</View>}
        {/* A compact sheet scrolls and sizes itself to its content; a nested ScrollView would shrink it. */}
        {layout.compact ? (
          <View style={{ padding: rows.length > 0 ? 6 : 0 }}>{rows}</View>
        ) : (
          <ScrollView keyboardShouldPersistTaps="handled" style={{ maxHeight: 360, flexGrow: 0, flexShrink: 1 }} contentContainerStyle={{ padding: rows.length > 0 ? 6 : 0 }}>{rows}</ScrollView>
        )}
        {/* Suggestions sit at the bottom, below the saved prompts. */}
        <Suggestions agentId={agentId} theme={theme} close={close} />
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
          await undoReplacement(onScreen(agentId, () => composers({ agentId })[0]), replacement);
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

function PromptRow(props: { prompt: Prompt; theme: PluginHostProps["theme"]; disabled: boolean; sending: boolean; onChoose(action: PromptAction): void }) {
  const { prompt, theme, disabled, sending, onChoose } = props;
  const { colors } = theme;
  const { t } = useTranslation(messages);
  const [overRow, rowHover] = useHover();
  const [overSend, sendHover] = useHover();
  const action = defaultAction(prompt.options, true);
  const base = theme.fontSize?.base ?? 13;
  const small = theme.fontSize?.sm ?? 12;
  return (
    <View style={{ flexDirection: "row", alignItems: "center", borderRadius: 8, backgroundColor: overRow || overSend ? colors.surface2 : "transparent" }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t(action === "send" ? "sendNamed" : "insertNamed", { title: prompt.title })}
        disabled={disabled}
        onPress={() => onChoose(action)}
        {...rowHover}
        style={({ pressed }) => ({ flex: 1, minWidth: 0, gap: 1, paddingVertical: 6, paddingHorizontal: 8, opacity: pressed ? 0.6 : 1 })}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
          {prompt.options.pin !== null && <Icon name="Pin" size={11} color={colors.foregroundMuted} />}
          <Text numberOfLines={1} style={{ color: colors.foreground, fontSize: base, lineHeight: Math.round(base * 1.4), fontWeight: "500", flexShrink: 1 }}>{prompt.title}</Text>
        </View>
        <Text numberOfLines={1} style={{ color: colors.foregroundMuted, fontSize: small, lineHeight: Math.round(small * 1.4) }}>{previewOf(prompt)}</Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("sendNamed", { title: prompt.title })}
        disabled={disabled}
        onPress={() => onChoose("send")}
        {...sendHover}
        hitSlop={8}
        style={({ pressed }) => {
          const active = pressed || sending;
          return {
            width: 28, height: 28, marginHorizontal: 8, alignItems: "center", justifyContent: "center", borderRadius: 7,
            backgroundColor: active ? SEND_BLUE_ACTIVE : overSend ? SEND_BLUE : SEND_BLUE_TINT,
            transform: [{ scale: active ? 0.92 : 1 }],
          };
        }}
      >
        <Icon name="Send" size={14} color={overSend || sending ? "#ffffff" : SEND_BLUE_GLYPH} />
      </Pressable>
    </View>
  );
}
