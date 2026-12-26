import { useTranslation, type PluginHostProps } from "@getpaseo/plugin/client";
import { TextInput } from "@getpaseo/plugin/client/ui";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { fillTemplate, parseVariables } from "../shared/templates";
import type { PromptAction } from "./composer-write";
import { messages } from "./messages";

type Colors = PluginHostProps["theme"]["colors"];

export function inputStyle(colors: Colors) {
  return {
    color: colors.foreground,
    backgroundColor: colors.surface0,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 8,
    paddingVertical: 7,
    paddingHorizontal: 10,
    fontSize: 13,
  };
}

/** One field per variable, filled with its default. Only variables without a default are required. */
export function VariableForm(props: {
  content: string;
  colors: Colors;
  action: PromptAction;
  busy: boolean;
  onSubmit(text: string): void;
  onBack(): void;
}) {
  const { content, colors, action, busy, onSubmit, onBack } = props;
  const { t } = useTranslation(messages);
  const variables = parseVariables(content);
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(variables.map(({ name, fallback }) => [name, fallback ?? ""])),
  );
  const missing = variables.some(({ name, fallback }) => fallback === undefined && !values[name]?.trim());
  const blocked = missing || busy;
  return (
    <View style={{ gap: 10 }}>
      {variables.map(({ name }) => (
        <View key={name} style={{ gap: 4 }}>
          <Text style={{ color: colors.foregroundMuted, fontSize: 12 }}>{name}</Text>
          <TextInput
            accessibilityLabel={name}
            value={values[name] ?? ""}
            onChangeText={(value) => setValues((current) => ({ ...current, [name]: value }))}
            editable={!busy}
            autoCapitalize="none"
            autoCorrect={false}
            style={inputStyle(colors)}
          />
        </View>
      ))}
      {missing && <Text style={{ color: colors.foregroundMuted, fontSize: 12 }}>{t("required")}</Text>}
      <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 8 }}>
        <Pressable accessibilityRole="button" onPress={onBack} style={{ paddingVertical: 7, paddingHorizontal: 12 }}>
          <Text style={{ color: colors.foreground, fontSize: 13 }}>{t("back")}</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: blocked }}
          disabled={blocked}
          onPress={() => onSubmit(fillTemplate(content, values))}
          style={{ paddingVertical: 7, paddingHorizontal: 12, borderRadius: 8, backgroundColor: colors.accent, opacity: blocked ? 0.5 : 1 }}
        >
          <Text style={{ color: colors.accentForeground, fontSize: 13, fontWeight: "600" }}>{t(action)}</Text>
        </Pressable>
      </View>
    </View>
  );
}
