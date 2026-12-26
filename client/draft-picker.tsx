import { useComposer, useRpc, useTranslation, type PluginComposerItemProps } from "@getpaseo/plugin/client";
import { Action, Combobox, Modal } from "@getpaseo/plugin/client/ui";
import { useState } from "react";
import { listPrompts, type Prompt } from "../shared/prompts";
import { askFor, localDate, renderPrompt, type AutoValues } from "../shared/render";
import { previewOf, searchPrompts, sortPrompts } from "../shared/search";
import { undoReplacement, writePrompt, type Replacement } from "./composer-write";
import { messages } from "./messages";
import { VariableForm } from "./variable-form";

/**
 * Pills only exist on running agents, so a new agent's draft and the New workspace screen get a
 * picker inside the composer. It always inserts: there is no agent to send to yet. The project is
 * not known here, so prompts of every project are listed, each with its project's name.
 */
export function DraftPromptPicker({ theme }: PluginComposerItemProps) {
  const composer = useComposer();
  const { t } = useTranslation(messages);
  const list = useRpc(listPrompts);
  const [filling, setFilling] = useState<Prompt | null>(null);
  const [replaced, setReplaced] = useState<Replacement | null>(null);
  if (composer.context === "agent") return null;

  const auto = (): AutoValues => ({ prompt: composer.prompt, date: localDate(), branch: null, project: null, workspace: null, directory: null });
  const insert = async (prompt: Prompt, answers?: Record<string, string>) => {
    setReplaced(await writePrompt(() => composer, renderPrompt(prompt.content, auto(), answers), t("noComposer")));
  };
  return (
    <>
      <Combobox
        title={t("prompts")}
        icon="TextCursorInput"
        value={null}
        search={async ({ query }) =>
          searchPrompts(sortPrompts((await list({})).prompts), query).map((prompt) => ({
            id: prompt.id,
            label: prompt.options.project ? `${prompt.title} (${prompt.options.project})` : prompt.title,
            description: previewOf(prompt),
            prompt,
          }))
        }
        onSelect={async ({ item }) => {
          if (askFor(item.prompt.content, auto()).length > 0) setFilling(item.prompt);
          else await insert(item.prompt);
        }}
      />
      {replaced && composer.prompt === replaced.after && (
        <Action
          title={t("undo")}
          icon="Undo2"
          onPress={async () => {
            await undoReplacement(() => composer, replaced);
            setReplaced(null);
          }}
        />
      )}
      {filling && (
        <Modal title={filling.title} open onOpenChange={(open) => !open && setFilling(null)}>
          <Modal.Content>
            <VariableForm
              variables={askFor(filling.content, auto())}
              colors={theme.colors}
              action="insert"
              busy={false}
              onBack={() => setFilling(null)}
              onSubmit={(values) => {
                setFilling(null);
                void insert(filling, values);
              }}
            />
          </Modal.Content>
        </Modal>
      )}
    </>
  );
}
