// Generated from the prompt-rec skill, which owns these rules. Do not edit.
export const MESSAGE_RULES = [
  "- Name the action and its target. \"Commit and push\" works where a bare \"yes\" is unclear, because the agent may have offered several things.",
  "- Ask for the action itself (\"fix it\"), since an agent asked whether it can suggest something only suggests.",
  "- Say where the work ends, as a result that can be checked, and name everything it covers. The agent takes the words literally and does not widen them.",
  "- Include deploying, publishing, deleting, paying or sending something outside only when the conversation already settled on or offered exactly that.",
  "- Add no requirement, file or fact that the person or the conversation has not given.",
].join("\n");
