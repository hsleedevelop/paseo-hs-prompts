HS Prompts puts a saved prompt into the composer so you can edit it before sending. Nothing is sent until you send it.

- **HS Prompts** above a running agent's composer opens a searchable list. Press a prompt to insert it at the cursor. Press the send icon beside it to send the prompt on its own and leave your draft alone.
- A new agent's draft and the New workspace screen have the same list inside the composer. There it only inserts.
- A prompt with variables, such as `{{ target }}` or `{{ focus | security }}`, asks for their values first.

## Where prompts live

It reads the library of Prompt Manager on the daemon host: the directory in `~/.config/paseo/prompt-manager.json`, else `~/.config/paseo/prompt-lib`. It never writes there; add and edit prompts in Prompt Manager.

Optional values go inside the `paseo` JSON of a prompt's frontmatter, under `hs`:

```md
---
paseo: {"description":"Commit and push","tags":[],"hs":{"title":"Commit + push","pin":1,"send":false}}
---
```

`title` is the shown name, `pin` puts the prompt first, and `send: true` makes pressing the prompt send it. Saving that prompt in Prompt Manager removes the `hs` values.

## Limits

- The plugin contacts no service. A prompt you send goes to the agent's provider like any message.
- Prompts of more than 512 KB, or beyond 4 MB in total, are listed as unreadable.
