import { useTranslation } from "@getpaseo/plugin/client";
import { useState } from "react";
import { View } from "react-native";
import type { TemplateVariable } from "../shared/templates";
import type { PromptAction } from "./composer-write";
import { messages } from "./messages";
import { Button, Notice, TextField, wrapRow, type Colors } from "./ui";

/** One field per variable, filled with its default. Only variables without a default are required. */
export function VariableForm(props: {
  variables: readonly TemplateVariable[];
  colors: Colors;
  action: PromptAction;
  busy: boolean;
  onSubmit(values: Record<string, string>): void;
  onBack(): void;
}) {
  const { variables, colors, action, busy, onSubmit, onBack } = props;
  const { t } = useTranslation(messages);
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(variables.map(({ name, fallback }) => [name, fallback ?? ""])),
  );
  const missing = variables.some(({ name, fallback }) => fallback === undefined && !values[name]?.trim());
  return (
    <View style={{ gap: 10 }}>
      {variables.map(({ name }) => (
        <TextField key={name} label={name} colors={colors} value={values[name] ?? ""} disabled={busy} onChange={(value) => setValues((current) => ({ ...current, [name]: value }))} />
      ))}
      {missing && <Notice text={t("required")} colors={colors} />}
      <View style={{ ...wrapRow, justifyContent: "flex-end" }}>
        <Button title={t("back")} colors={colors} onPress={onBack} disabled={busy} />
        <Button title={t(action)} colors={colors} tone="primary" onPress={() => onSubmit(values)} disabled={missing || busy} />
      </View>
    </View>
  );
}
