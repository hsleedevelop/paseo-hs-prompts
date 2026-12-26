import { useTranslation, type PluginScreenProps } from "@getpaseo/plugin/client";
import { Icon, ScrollView, TextInput } from "@getpaseo/plugin/client/ui";
import { useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { Prompt } from "../shared/prompts";
import { previewOf, searchPrompts, sortPrompts } from "../shared/search";
import { Editor } from "./editor";
import { ImportPane } from "./import-pane";
import { useLibrary, usePullOnOpen } from "./library";
import { messages } from "./messages";
import { SettingsPane } from "./settings-pane";
import { Button, Chip, errorText, inputStyle, Notice, wrapRow, type Colors } from "./ui";

type Pane = { kind: "empty" } | { kind: "new" } | { kind: "import" } | { kind: "settings" } | { kind: "prompt"; id: string };

/** Lists the library beside an editor; on a phone, one of the two at a time. */
export function LibraryScreen({ theme, layout, params }: PluginScreenProps) {
  const { colors } = theme;
  const { t } = useTranslation(messages);
  const [archived, setArchived] = useState(false);
  const [query, setQuery] = useState("");
  const [pane, setPane] = useState<Pane>(params.mode === "new" ? { kind: "new" } : { kind: "empty" });
  /** Where the user wanted to go when unsaved edits stopped them. */
  const [blocked, setBlocked] = useState<{ go(): void } | null>(null);
  const dirty = useRef(false);
  const library = useLibrary(archived);
  usePullOnOpen();
  const prompts = searchPrompts(sortPrompts(library.data?.prompts ?? []), query);
  const selected = pane.kind === "prompt" ? library.data?.prompts.find(({ id }) => id === pane.id) : undefined;

  const guard = (go: () => void) => {
    if (dirty.current) setBlocked({ go });
    else go();
  };
  const show = (next: Pane, fresh = false) => guard(() => {
    setPane(next);
    // Files can change outside this screen, through Git or an editor.
    if (fresh) void library.refetch();
  });
  const onDirty = (value: boolean) => {
    dirty.current = value;
    if (!value) setBlocked(null);
  };
  const nextPin = Math.max(0, ...(library.data?.prompts ?? []).map(({ options }) => options.pin ?? 0)) + 1;

  const list = (
    <View style={{ flex: layout.compact ? 1 : undefined, width: layout.compact ? undefined : 300, gap: 10, padding: 12, borderRightWidth: layout.compact ? 0 : 1, borderColor: colors.border }}>
      <View style={wrapRow}>
        <Button title={t("newPrompt")} icon="Plus" tone="primary" colors={colors} onPress={() => show({ kind: "new" })} />
        <Button title={t("import")} icon="Import" colors={colors} onPress={() => show({ kind: "import" })} />
        <Button title={t("settings")} icon="Settings2" colors={colors} onPress={() => show({ kind: "settings" })} />
      </View>
      <TextInput
        accessibilityLabel={t("search")}
        placeholder={t("search")}
        placeholderTextColor={colors.foregroundMuted}
        value={query}
        onChangeText={setQuery}
        autoCapitalize="none"
        autoCorrect={false}
        style={inputStyle(colors)}
      />
      <View style={wrapRow}>
        {[false, true].map((value) => (
          <Chip
            key={String(value)}
            title={t(value ? "archived" : "active")}
            active={archived === value}
            colors={colors}
            onPress={() => guard(() => { setArchived(value); setPane({ kind: "empty" }); })}
          />
        ))}
      </View>
      {library.isPending && <Notice text={t("loading")} colors={colors} />}
      {library.error && <Notice text={errorText(library.error)} colors={colors} tone="danger" />}
      {library.data && prompts.length === 0 && <Notice text={t(query ? "noMatch" : archived ? "noArchived" : "empty")} colors={colors} />}
      <ScrollView keyboardShouldPersistTaps="handled" style={{ flex: 1 }}>
        {prompts.map((prompt) => (
          <ListRow key={prompt.id} prompt={prompt} colors={colors} active={pane.kind === "prompt" && pane.id === prompt.id} onPress={() => show({ kind: "prompt", id: prompt.id }, true)} />
        ))}
        {(library.data?.skipped ?? []).map(({ id, reason }) => (
          <Notice key={id} text={t("skipped", { names: `${id} (${reason})` })} colors={colors} tone="warning" />
        ))}
      </ScrollView>
    </View>
  );

  const opened = (id: string) => {
    setArchived(false);
    setPane({ kind: "prompt", id });
  };
  const detail = (
    <ScrollView keyboardShouldPersistTaps="handled" style={{ flex: 1 }} contentContainerStyle={{ padding: 16, gap: 14, maxWidth: 820 }}>
      {layout.compact && <View style={wrapRow}><Button title={t("back")} icon="ChevronLeft" colors={colors} onPress={() => show({ kind: "empty" })} /></View>}
      {blocked && (
        <View accessibilityRole="alert" style={{ ...wrapRow, padding: 10, borderRadius: 8, backgroundColor: colors.surface2 }}>
          <Notice text={t("unsaved")} colors={colors} tone="warning" />
          <Button title={t("discard")} tone="danger" colors={colors} onPress={() => { const { go } = blocked; onDirty(false); go(); }} />
          <Button title={t("keepEditing")} colors={colors} onPress={() => setBlocked(null)} />
        </View>
      )}
      {pane.kind === "empty" && <Notice text={t("choosePrompt")} colors={colors} />}
      {pane.kind === "new" && <Editor key="new" prompt={null} nextPin={nextPin} colors={colors} onDirty={onDirty} onSaved={opened} onClosed={() => setPane({ kind: "empty" })} />}
      {selected && <Editor key={selected.id} prompt={selected} nextPin={nextPin} colors={colors} onDirty={onDirty} onSaved={opened} onClosed={() => setPane({ kind: "empty" })} />}
      {pane.kind === "import" && <ImportPane colors={colors} />}
      {pane.kind === "settings" && <SettingsPane colors={colors} />}
    </ScrollView>
  );

  if (layout.compact) return <View style={{ flex: 1, backgroundColor: colors.surface0 }}>{pane.kind === "empty" ? list : detail}</View>;
  return <View style={{ flex: 1, flexDirection: "row", backgroundColor: colors.surface0 }}>{list}{detail}</View>;
}

function ListRow({ prompt, colors, active, onPress }: { prompt: Prompt; colors: Colors; active: boolean; onPress(): void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={prompt.title}
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={({ pressed }) => ({ gap: 2, padding: 8, borderRadius: 6, backgroundColor: active || pressed ? colors.surface2 : "transparent" })}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
        {prompt.options.pin !== null && <Icon name="Pin" size={11} color={colors.foregroundMuted} />}
        <Text numberOfLines={1} style={{ color: colors.foreground, fontSize: 13, fontWeight: "600", flexShrink: 1 }}>{prompt.title}</Text>
      </View>
      <Text numberOfLines={1} style={{ color: colors.foregroundMuted, fontSize: 12 }}>{[prompt.folder, prompt.options.project, previewOf(prompt)].filter(Boolean).join(" · ")}</Text>
    </Pressable>
  );
}
