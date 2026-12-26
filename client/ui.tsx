import type { PluginHostProps } from "@getpaseo/plugin/client";
import { Icon, TextInput } from "@getpaseo/plugin/client/ui";
import { useState, type ReactNode } from "react";
import { Pressable, Text, View, type TextStyle } from "react-native";

export type Colors = PluginHostProps["theme"]["colors"];

export const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

export function inputStyle(colors: Colors): TextStyle {
  return {
    color: colors.foreground, backgroundColor: colors.surface0, borderColor: colors.border,
    borderWidth: 1, borderRadius: 8, paddingVertical: 7, paddingHorizontal: 10, fontSize: 13, minWidth: 0,
  };
}

export function Button(props: {
  title: string; colors: Colors; onPress(): void; icon?: string; tone?: "primary" | "plain" | "danger"; disabled?: boolean; label?: string;
}) {
  const { title, colors, onPress, icon, tone = "plain", disabled = false, label } = props;
  const color = tone === "primary" ? colors.accentForeground : tone === "danger" ? colors.statusDanger : colors.foreground;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label ?? title}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: 7, paddingHorizontal: 12, borderRadius: 8,
        backgroundColor: tone === "primary" ? colors.accent : colors.surface2, opacity: disabled ? 0.45 : pressed ? 0.7 : 1,
      })}
    >
      {icon && <Icon name={icon} size={14} color={color} />}
      <Text style={{ color, fontSize: 13, fontWeight: tone === "primary" ? "600" : "400" }}>{title}</Text>
    </Pressable>
  );
}

/** Pointer hover, which only web and desktop report. */
export function useHover() {
  const [hovered, setHovered] = useState(false);
  return [hovered, { onHoverIn: () => setHovered(true), onHoverOut: () => setHovered(false) }] as const;
}

/** A secondary action without a fill until it is pointed at. Without a title it is only its icon. */
export function QuietButton(props: {
  icon: string; label: string; colors: Colors; onPress(): void; title?: string; size?: number; disabled?: boolean; onHover?(hovered: boolean): void;
}) {
  const { icon, label, colors, onPress, title, size = 12, disabled = false, onHover } = props;
  const [hovered, setHovered] = useState(false);
  const hover = (value: boolean) => {
    setHovered(value);
    onHover?.(value);
  };
  const color = hovered && !disabled ? colors.foreground : colors.foregroundMuted;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      onHoverIn={() => hover(true)}
      onHoverOut={() => hover(false)}
      hitSlop={6}
      style={({ pressed }) => ({
        flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, height: 28, minWidth: 28, flexShrink: 0,
        paddingHorizontal: title ? 8 : 0, borderRadius: 6, opacity: disabled ? 0.45 : 1,
        backgroundColor: !disabled && (hovered || pressed) ? colors.surface2 : "transparent",
      })}
    >
      <Icon name={icon} size={14} color={color} />
      {title && <Text style={{ color, fontSize: size }}>{title}</Text>}
    </Pressable>
  );
}

/** An on/off or one-of-several choice. */
export function Chip({ title, colors, active, onPress, disabled = false }: { title: string; colors: Colors; active: boolean; onPress(): void; disabled?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ selected: active, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={{
        paddingVertical: 5, paddingHorizontal: 10, borderRadius: 999, borderWidth: 1, opacity: disabled ? 0.45 : 1,
        borderColor: active ? colors.accent : colors.border, backgroundColor: active ? colors.accent : "transparent",
      }}
    >
      <Text style={{ color: active ? colors.accentForeground : colors.foreground, fontSize: 12 }}>{title}</Text>
    </Pressable>
  );
}

export function Field({ label, hint, colors, children }: { label: string; hint?: string; colors: Colors; children: ReactNode }) {
  return (
    <View style={{ gap: 5 }}>
      <Text style={{ color: colors.foreground, fontSize: 12, fontWeight: "600" }}>{label}</Text>
      {children}
      {hint && <Text style={{ color: colors.foregroundMuted, fontSize: 12, lineHeight: 17 }}>{hint}</Text>}
    </View>
  );
}

export function TextField(props: { label: string; hint?: string; colors: Colors; value: string; onChange(value: string): void; disabled?: boolean; lines?: number; placeholder?: string }) {
  const { label, hint, colors, value, onChange, disabled = false, lines, placeholder } = props;
  return (
    <Field label={label} hint={hint} colors={colors}>
      <TextInput
        accessibilityLabel={label}
        value={value}
        onChangeText={onChange}
        editable={!disabled}
        multiline={lines !== undefined}
        placeholder={placeholder}
        placeholderTextColor={colors.foregroundMuted}
        autoCapitalize="none"
        autoCorrect={false}
        style={{ ...inputStyle(colors), ...(lines !== undefined && { minHeight: lines * 19 + 16, textAlignVertical: "top" as const, lineHeight: 19 }) }}
      />
    </Field>
  );
}

export function Notice({ text, colors, tone = "muted" }: { text: string; colors: Colors; tone?: "muted" | "danger" | "warning" | "success" }) {
  const color = { muted: colors.foregroundMuted, danger: colors.statusDanger, warning: colors.statusWarning, success: colors.statusSuccess }[tone];
  return <Text accessibilityRole={tone === "danger" ? "alert" : undefined} style={{ color, fontSize: 12, lineHeight: 17 }}>{text}</Text>;
}

export const wrapRow = { flexDirection: "row", flexWrap: "wrap", gap: 8, alignItems: "center" } as const;
