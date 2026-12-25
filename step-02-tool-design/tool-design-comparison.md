# Tool Design Comparison: Bad vs. Good `create_note`

This file compares a deliberately badly designed note-creation tool (`src/bad-create-note-tool.ts`) with the real `create_note` tool in `src/server.ts`. The bad tool is kept separate on purpose and is not imported or registered in the MCP server.

## Side-by-side differences

| Area | Bad version (`note`) | Good version (`create_note`) | Why the good version is picked more often |
| --- | --- | --- | --- |
| Name | `note` | `create_note` | `create_note` matches how users ask ("create/save/add a note"). `note` is vague and does not signal the action, so the model has less to match on. |
| Description | "Handles notes." | Explains when to use it ("when the user wants to save a new note") and what it returns (the created note including its id). | Descriptions act like prompts. The good description tells the model both the trigger and the result; the bad one gives almost no selection signal. |
| Input schema | `title`, `body`, `data` are all optional strings with no trim, no length limits, and overlapping meaning (`body` vs `data`). | `title` and `body` are required, trimmed, bounded (`1..120`, `1..4000`), and described. | Tight schemas prevent bad calls (empty/missing/oversized input) and make the expected arguments obvious. Loose optional fields let the model send ambiguous or incomplete data. |
| Output schema | None. | `outputSchema` defines the returned `note` shape (`id`, `title`, `body`, `createdAt`). | An output schema makes the result machine-checkable and predictable for the model and UI. |
| Structured output | None. Returns JSON dumped inside text (`"OK " + JSON.stringify(...)`). | Returns `structuredContent: { note }` plus a short human-readable text summary. | Structured content gives the model/UI reliable fields to reuse; text-only JSON is harder to consume safely. |
| Annotations | None. | Sets `readOnlyHint: false`, `destructiveHint: false`, `idempotentHint: false`, `openWorldHint: false`. | Annotations help hosts make safe permission decisions. Without them, the host has less information about side effects. |
| Errors | No validation or recoverable error path. It can silently create a bad note (missing title/body). | Validates input with Zod and returns clear, actionable `isError` results (for example, storage failure tells the user to try again). | Recoverable errors let the model fix the problem; silent bad data or opaque failures waste turns and confuse users. |
| Data shape | Uses `Date.now()` for id and `new Date().toString()` for time; fields can be missing. | Uses `crypto.randomUUID()` and ISO timestamps; returns a complete, consistent note object. | Consistent IDs/timestamps are easier to store, display, and pass to `get_note`/`delete_note`.

## Expected effect

When a user says "save a note that I called Ali about the price list," the model is more likely to pick `create_note` because the name and description match the intent, and the schema makes the required `title` and `body` obvious. The bad `note` tool is easy to miss, easy to call with the wrong shape, and gives back a result that is harder for the model to use.
