HS Prompts keeps your saved prompts and the likely next prompt one press away, and puts them into the composer so you can edit them before sending. Nothing enters the composer until you press something, and nothing is sent unless you press a blue send button or marked a prompt as **Send right away**.

## Saved prompts

- One **HS Prompts** button above a running agent's composer opens everything: the suggestions, a searchable list of saved prompts, and Manage. Press a prompt to insert it at the cursor. Press the blue send button beside it to send the prompt on its own and leave your draft alone.
- A new agent's draft and the New workspace screen have the same list inside the composer, which only inserts. **Attach** in the composer's menu adds a prompt to a message instead.
- **Manage** opens the library: create, edit, move, pin, archive and import prompts, look at earlier versions and restore them. A save never overwrites a file that changed since you opened it.
- Pinned prompts come first, and settings can show the first three as their own buttons.

`{{ target }}` asks for a value, and `{{ focus | security }}` has a default. These fill themselves in: `{{prompt}}` (your draft, which the prompt then wraps, with **Undo**), `{{cursor}}`, `{{branch}}`, `{{project}}`, `{{workspace}}`, `{{directory}}` and `{{date}}`.

## Next prompt suggestions

Off by default, and set per Paseo host. After a turn, Claude suggests up to three messages you might send next, in your language. They show at the bottom of the HS Prompts popover, with a button for different ones and a switch for the session. On web and desktop the best one is also the empty composer's placeholder, where the right arrow key inserts it. Suggestions go away when the next turn starts.

The placeholder relies on how the Paseo app draws its message box, not on a plugin API. If an update changes that, the popover still has the suggestions.

## Scope a short go-ahead

Type a short go-ahead like "ok" or "진행해" and a **Scope** button appears beside the composer. Press it and Claude rewrites your draft into one instruction that states the goal, a finish line, and where to stop — taken from the agent's last reply. It never sends, and an **Undo** turns the pill back. It shows only for a short draft, so it stays out of the way otherwise.

## Where data goes

- Prompts are Markdown files on the daemon host, in the folder Prompt Manager uses: `~/.config/paseo/prompt-lib`, or the one set in `~/.config/paseo/prompt-manager.json`. Both plugins read the same files. Saving a prompt in Prompt Manager removes HS Prompts' own values: title, pin, send right away and project.
- **Git sync** is off by default. It commits prompt files and versions and exchanges them with the repository you choose, using the host's own Git sign-in. Use a private repository. When both sides changed the same prompt it stops and keeps both.
- **Scope**, when you press it, sends your short draft and the end of the agent's last reply to Claude through the host's CLI, the same way suggestions do.
- **Suggestions**, when on, send up to 6,000 characters of the recent conversation, with tool names but not their input or output, to Anthropic through the host's Claude Code CLI. That includes conversations with other providers' agents unless you choose Claude only. The run has no tools and is not saved. The host keeps only daily counts of how often suggestions were used.

Requires Paseo 0.22.4 or later. Suggestions need the Claude Code CLI, signed in on the host. The interface is in English and Korean.
