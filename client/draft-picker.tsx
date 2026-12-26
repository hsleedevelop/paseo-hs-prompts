import { useComposer, useRpc, useTranslation, type PluginComposerItemProps } from "@getpaseo/plugin/client";
import { Combobox, Modal } from "@getpaseo/plugin/client/ui";
import { useState } from "react";
import { listPrompts, type Prompt } from "../shared/prompts";
import { previewOf, searchPrompts, sortPrompts } from "../shared/search";
import { fillTemplate, parseVariables } from "../shared/templates";
import { insertPrompt } from "./composer-write";
import { messages } from "./messages";
import { VariableForm } from "./variable-form";

/**
 * Pills only exist on running agents, so a new agent's draft and the New workspace screen get a
 * picker inside the composer. It always inserts: there is no agent to send to yet.
 */
export function DraftPromptPicker({ theme }: PluginComposerItemProps) {
  const composer = useComposer();
  const { t } = useTranslation(messages);
  const list = useRpc(listPrompts);
  const [filling, setFilling] = useState<Prompt | null>(null);
  if (composer.context === "agent") return null;

  const insert = (text: string) => insertPrompt(composer, text, t("noComposer"));
  return (
    <>
      <Combobox
        title={t("prompts")}
        icon="TextCursorInput"
        value={null}
        search={async ({ query }) =>
          searchPrompts(sortPrompts((await list({})).prompts), query).map((prompt) => ({
            id: prompt.id,
            label: prompt.title,
            description: previewOf(prompt),
            prompt,
          }))
        }
        onSelect={async ({ item }) => {
          if (parseVariables(item.prompt.content).length > 0) setFilling(item.prompt);
          else await insert(fillTemplate(item.prompt.content, {}));
        }}
      />
      {filling && (
        <Modal title={filling.title} open onOpenChange={(open) => !open && setFilling(null)}>
          <Modal.Content>
            <VariableForm
              content={filling.content}
              colors={theme.colors}
              action="insert"
              busy={false}
              onBack={() => setFilling(null)}
              onSubmit={(text) => {
                setFilling(null);
                void insert(text);
              }}
            />
          </Modal.Content>
        </Modal>
      )}
    </>
  );
}
