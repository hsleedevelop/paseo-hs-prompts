import { useAgent, usePaseo, useTranslation, useWorkspace, type PluginClientContext } from "@getpaseo/plugin/client";
import { useToast } from "@getpaseo/plugin/client/ui";
import { useState } from "react";
import type { Prompt } from "../shared/prompts";
import { askFor, localDate, renderPrompt, type AutoValues } from "../shared/render";
import { onScreen } from "./composer-bridge";
import { createSingleFlight, writePrompt, type ComposerReader, type PromptAction, type Replacement } from "./composer-write";
import { messages } from "./messages";
import { createStore } from "./store";
import { errorText } from "./ui";

export type Composers = PluginClientContext["composers"];

/** Drafts replaced by a `{{prompt}}` prompt, by agent id, offered back until they no longer apply. */
export const replacements = createStore<Replacement>();

/** Where an agent works. Snapshot fields are null until Paseo reports them. */
export function useAgentPlace(workspaceId: string, agentId: string): Omit<AutoValues, "prompt" | "date"> {
  const workspace = useWorkspace(workspaceId);
  const agent = useAgent(agentId);
  return {
    branch: workspace?.branch ?? null,
    project: workspace?.projectDisplayName ?? null,
    workspace: workspace ? (workspace.title ?? workspace.name) : null,
    directory: agent?.cwd ?? workspace?.directory ?? null,
  };
}

/** Inserts or sends saved prompts for one agent, one at a time. */
export function useAgentPrompts(composers: Composers, workspaceId: string, agentId: string) {
  const { t } = useTranslation(messages);
  const paseo = usePaseo();
  const toast = useToast();
  const place = useAgentPlace(workspaceId, agentId);
  const [busy, setBusy] = useState<{ id: string; action: PromptAction } | null>(null);
  const [once] = useState(createSingleFlight);
  const read: ComposerReader = onScreen(agentId, () => composers({ agentId })[0]);
  const auto = (): AutoValues => ({ ...place, prompt: read()?.prompt ?? "", date: localDate() });

  return {
    project: place.project,
    busy,
    questions: (prompt: Prompt) => askFor(prompt.content, auto()),
    /** Resolves true once the prompt is inserted or sent; failures are shown in a toast. */
    async run(prompt: Prompt, action: PromptAction, answers: Record<string, string> = {}): Promise<boolean> {
      let done = false;
      setBusy({ id: prompt.id, action });
      try {
        await once(async () => {
          const rendered = renderPrompt(prompt.content, auto(), answers);
          if (action === "insert") {
            replacements.set(agentId, await writePrompt(read, rendered, t("noComposer")));
          } else {
            await paseo.agents.ref(agentId).send(rendered.text);
            toast.show(t("sent", { title: prompt.title }), { variant: "success" });
          }
          done = true;
        });
      } catch (error) {
        toast.error(errorText(error));
      } finally {
        setBusy(null);
      }
      return done;
    },
  };
}
