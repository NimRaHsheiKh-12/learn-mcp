# Step 03 notes: Resources and Prompts: The Other Two MCP Primitives

Live server: https://learn-mcp-step-03.nimra-automation.workers.dev/mcp
Route: On my own
Hours: in class 0 · at home 6 · total 6

## What I built and how to run it

I copied my step 2 notes server into `step-03-resources-and-prompts/` and added the other two MCP primitives. Each note is now also published as a read-only resource at `note://{id}`, with a resource template, `resources/list` and `resources/read`, plus a list-changed notification when a note is created or deleted. I added one prompt, `summarize_notes` (with an optional `tag` argument), whose messages tell the model to use the notes tools and resources. The four notes tools stay, so the same data is reachable as a tool, a resource and a prompt.

Run locally with `npm install`, `npm run dev` and `npm test`; deploy with `npm run deploy`. I manually tested `subscriptions/listen` with two terminals: I held a listen stream open in one terminal and used the other to call `create_note`, then `delete_note` on the same Worker isolate. Both mutations triggered `notifications/resources/list_changed` on the open stream.

## My decisions

- Keep `create_note`, `list_notes`, `get_note` and `delete_note` as tools, so the model can find or change a note mid-answer without the user attaching anything.
- Publish a fixed note as `note://{id}` and keep `resources/read` read-only; any change of state belongs in a tool.
- Keep `summarize_notes` small as a prompt, since a skill over MCP (step 10) is the better fit for reusable procedures.
- Nothing needs to move; the tools give a portable path to the same data when a client hides resources or prompts.

## Checklist

- [ ] Fork is synced with the bootcamp repo
- [ ] All Step 03 code is in `step-03-resources-and-prompts/` and pushed to my fork
- [ ] No secrets committed (`.dev.vars.example` only)
- [x] Server deployed to my Cloudflare account and the `/mcp` URL above works
- [ ] Works in claude.ai or Claude Desktop
- [ ] Works in ChatGPT (custom MCP server), or noted below how ChatGPT shows resources and prompts today (resource/prompt support may vary by client)
- [ ] `claude.png` and `chatgpt.png` committed, showing a note attached as a resource and a prompt being run (or the MCP Inspector)
- [x] This NOTES.md starts with the live `/mcp` URL
- [ ] Reflection lines at the end of this NOTES.md
- [ ] Tagged `step-03-done` and pushed in GitHub Desktop
- [ ] Submitted through the form (fork URL, last step completed, live server URL)

## Tools vs Resources vs Prompts

The three MCP primitives differ mainly in **who decides to use them**:

| Primitive | Who controls it | Our features | Why |
| --- | --- | --- | --- |
| **Tool** | The **model** picks it when it decides an action is needed | `create_note`, `list_notes`, `get_note`, `delete_note` | Creating and deleting notes change data, so they must be tools. Listing and getting notes are model-driven lookups with arguments, so keeping them as tools means the model can find a note mid-answer without the user attaching anything. |
| **Resource** | The **app or user** chooses to attach it | `note://{id}` (template + `resources/list`, `resources/read`) | A note at a fixed address is read-only data the user can deliberately attach to a chat. Reading a resource has no side effects. |
| **Prompt** | The **user** picks it, often from a slash menu | `summarize_notes` (optional `tag`) | A ready-made message template the user starts on purpose. It returns instructions for the model, not the finished summary itself. |

Everything the step 2 server did stays as tools, so the same notes are reachable all three ways. Client support varies, so keeping the tools gives a portable path to the same data even when a client hides resources or prompts. In resources and prompts, our `note://{id}` read is read-only; any change of state belongs in a tool.

Nothing needs to move. If I wanted to add a reusable procedure later (for example "prepare a weekly sales review"), a skill over MCP would fit better than another prompt.

## Why MCP prompts are not widely used yet

Prompts are still part of the MCP spec and are not deprecated, but few servers use them today. In practice, people often prefer asking the model directly for what they want, and clients show prompt menus in different ways (some barely surface them at all). Because a prompt only starts when a person picks it from a menu, it is awkward for procedures the model should load on its own. That job has largely moved to skills over MCP.

## How Skills over MCP (`skill://`) differ from normal Resources

Both are delivered as resources and read with `resources/read`, so resources are the transport underneath both. The difference is what they carry and who pulls them in:

- A **normal resource** is data at a URI (like `note://42`) that the **app or user** attaches to the conversation as context.
- A **skill** (`skill://...`) is a reusable set of instructions/procedures that the **model** loads when the task calls for it, without the user hunting through an attach menu.

That is why skills work better across clients than prompt menus: the model reaches for the procedure when it needs it, instead of relying on client-specific prompt UI.

## List-changed notifications

I manually tested this with two terminals against the local Worker: one held a `subscriptions/listen` stream open, and the other sent `create_note` and then `delete_note`. Both successful mutations triggered `notifications/resources/list_changed` on the open stream.

When `create_note` or `delete_note` succeeds, the server publishes `resources_list_changed` on a module-level `InMemoryServerEventBus` shared by the per-request MCP handlers. A `subscriptions/listen` stream that is already open on the same Worker isolate receives `notifications/resources/list_changed`; a request handled by a different isolate does not, and a client without an open listen stream gets nothing. Because Cloudflare can route requests to different isolates, these in-memory notifications are best-effort and same-isolate only. The note data itself lives in Workers KV, so every client still sees the new or deleted note on its next `resources/list` or `resources/read`, and a reliable cross-isolate notification would need a Durable Object or an external pub/sub service (step 11 onward).

## ChatGPT note

Step 03 testing in ChatGPT is still pending, so I have not yet recorded how ChatGPT shows resources and prompts today. I will fill this in once I have tested the deployed server there.

## Practice

Practice: 1 D, 2 A, 3 B, 4 C, 5 D, 6 A, 7 B, 8 C, 9 D, 10 B, 11 C, 12 B, 13 A, 14 D, 15 A

## Reflection

- learned: The three MCP primitives are split by who controls them — model, app/user, and user.
- hard: Understanding why list-changed notifications only reach clients with an open subscriptions/listen stream on the same Worker isolate; testing with two terminals and a Vitest stream test confirmed both `create_note` and `delete_note` triggered `notifications/resources/list_changed`.
- next: How skills served over MCP (`skill://`) in step 10 replace prompts for reusable procedures.
