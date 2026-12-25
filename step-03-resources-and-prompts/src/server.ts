import { McpServer, ResourceTemplate, type ServerEventBus } from "@modelcontextprotocol/server";
import * as z from "zod/v4";

export type Env = {
  NOTES: KVNamespace;
};

type Note = {
  id: string;
  title: string;
  body: string;
  createdAt: string;
};

const noteSchema = z.object({
  id: z.string().min(1).max(200),
  title: z.string().min(1).max(120),
  body: z.string().min(1).max(4000),
  createdAt: z.string().min(1),
});

const createNoteInputSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, "Title is required")
    .max(120, "Title must be 120 characters or fewer")
    .describe("Short title for the note"),
  body: z
    .string()
    .trim()
    .min(1, "Body is required")
    .max(4000, "Body must be 4000 characters or fewer")
    .describe("The note content to store"),
});

const createNoteOutputSchema = z.object({
  note: noteSchema,
});

const listNotesInputSchema = z.object({
  limit: z
    .number()
    .int("Limit must be a whole number")
    .min(1, "Limit must be at least 1")
    .max(20, "Limit must be 20 or fewer")
    .default(10)
    .describe("Maximum number of notes to return (1-20, default 10)"),
  cursor: z
    .string()
    .trim()
    .min(1, "Cursor must not be empty")
    .max(1024, "Cursor is too long")
    .optional()
    .describe("Opaque cursor from a previous list_notes result to fetch the next page"),
});

const noteSummarySchema = z.object({
  id: z.string(),
  title: z.string(),
  createdAt: z.string(),
  bodyPreview: z.string(),
});

const listNotesOutputSchema = z.object({
  notes: z.array(noteSummarySchema),
  cursor: z.string().optional(),
  listComplete: z.boolean(),
});

const getNoteInputSchema = z.object({
  id: z
    .string()
    .trim()
    .min(1, "Note id is required")
    .max(200, "Note id is too long")
    .describe("The id of the note to retrieve"),
});

const getNoteOutputSchema = z.object({
  note: noteSchema,
});

const deleteNoteInputSchema = z.object({
  id: z
    .string()
    .trim()
    .min(1, "Note id is required")
    .max(200, "Note id is too long")
    .describe("The id of the note to delete"),
});

const deleteNoteOutputSchema = z.object({
  deleted: z.boolean(),
  id: z.string(),
  title: z.string().optional(),
});

function noteKey(id: string): string {
  return `note:${id}`;
}

function noteUri(id: string): string {
  return `note://${id}`;
}

function noteIdFromUri(uri: URL): string | null {
  if (uri.protocol !== "note:") {
    return null;
  }
  const id = decodeURIComponent(uri.hostname || uri.pathname.replace(/^\/\//, ""));
  return id.length > 0 ? id : null;
}

function asTextSummary(text: string) {
  return [{ type: "text" as const, text }];
}

function previewBody(body: string): string {
  const maxLength = 120;
  if (body.length <= maxLength) {
    return body;
  }
  return `${body.slice(0, maxLength - 1)}…`;
}

function parseStoredNote(raw: string, key: string): Note | null {
  try {
    const parsed = JSON.parse(raw) as unknown;
    const result = noteSchema.safeParse(parsed);
    if (!result.success) {
      return null;
    }
    return result.data;
  } catch {
    // Ignore malformed stored values so one bad record does not break listing.
    void key;
    return null;
  }
}

async function listStoredNotes(env: Env): Promise<Note[]> {
  const notes: Note[] = [];
  let cursor: string | undefined;

  do {
    const page = await env.NOTES.list({ prefix: "note:", cursor });
    for (const key of page.keys) {
      const raw = await env.NOTES.get(key.name, "text");
      if (raw === null) {
        continue;
      }
      const note = parseStoredNote(raw, key.name);
      if (note) {
        notes.push(note);
      }
    }
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);

  notes.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));
  return notes;
}

function toolError(message: string, structuredContent: Record<string, unknown>) {
  return {
    content: asTextSummary(message),
    structuredContent,
    isError: true,
  };
}

export function createServer(env: Env, bus: ServerEventBus): McpServer {
  // A new server is created for every request so no request state is shared.
  const server = new McpServer({
    name: "learn-mcp-step-03",
    version: "0.1.0",
  });

  server.registerResource(
    "note",
    new ResourceTemplate("note://{id}", {
      list: async () => {
        const notes = await listStoredNotes(env);
        return {
          resources: notes.map((note) => ({
            uri: noteUri(note.id),
            name: note.title,
            description: `Note created at ${note.createdAt}`,
            mimeType: "text/plain; charset=utf-8",
            annotations: {
              lastModified: note.createdAt,
            },
          })),
        };
      },
    }),
    {
      title: "Note",
      description: "A saved note. Read a specific note by its note://{id} URI.",
      mimeType: "text/plain; charset=utf-8",
    },
    async (uri) => {
      const id = noteIdFromUri(uri);
      if (!id) {
        throw new Error(`Invalid note resource URI: ${uri.href}. Expected note://{id}.`);
      }

      const raw = await env.NOTES.get(noteKey(id), "text");
      if (raw === null) {
        throw new Error(`Note not found: ${id}. Use list_notes or resources/list to find valid note IDs.`);
      }

      const note = parseStoredNote(raw, noteKey(id));
      if (!note) {
        throw new Error(`Note "${id}" could not be read because its stored data is invalid.`);
      }

      return {
        contents: [
          {
            uri: noteUri(note.id),
            name: note.title,
            title: note.title,
            mimeType: "text/plain; charset=utf-8",
            text: `Title: ${note.title}\nID: ${note.id}\nCreated: ${note.createdAt}\n\n${note.body}`,
            annotations: {
              lastModified: note.createdAt,
            },
          },
        ],
      };
    },
  );

  server.registerPrompt(
    "summarize_notes",
    {
      title: "Summarize notes",
      description:
        "Creates a ready-made prompt that asks the model to summarize saved notes using the notes tools and resources.",
      argsSchema: z.object({
        tag: z
          .preprocess((value) => {
            if (typeof value !== "string") return undefined;
            const trimmed = value.trim();
            return trimmed.length > 0 ? trimmed : undefined;
          }, z.string().max(80, "Tag must be 80 characters or fewer").optional())
          .describe("Optional word or tag to focus the summary on"),
      }),
    },
    async ({ tag }) => {
      const focus = tag
        ? `Focus only on notes related to "${tag}". If a note is not related, skip it.`
        : "Summarize the notes as a whole.";

      return {
        description: tag ? `Summarize notes related to "${tag}"` : "Summarize saved notes",
        messages: [
          {
            role: "user",
            content: {
              type: "text",
              text: [
                "Please summarize my saved notes.",
                focus,
                "Use the notes tools and resources to gather context before summarizing.",
                "Start by calling list_notes (or reading resources/list) to discover available notes.",
                "Then read relevant note details with get_note or by reading note://{id} resources.",
                "Return a short summary with key points and mention which note IDs you used.",
                "If there are no relevant notes, say so clearly.",
              ].join(" "),
            },
          },
        ],
      };
    },
  );

  server.registerTool(
    "create_note",
    {
      title: "Create note",
      description:
        "Use this tool when the user wants to save a new note. It stores a note with a title and body and returns the created note including its id.",
      inputSchema: createNoteInputSchema,
      outputSchema: createNoteOutputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async ({ title, body }) => {
      const note: Note = {
        id: crypto.randomUUID(),
        title,
        body,
        createdAt: new Date().toISOString(),
      };

      try {
        await env.NOTES.put(noteKey(note.id), JSON.stringify(note));
      } catch {
        return toolError("Could not save the note right now. Please try creating the note again.", {
          note: {
            id: note.id,
            title: note.title,
            body: note.body,
            createdAt: note.createdAt,
          },
        });
      }

      bus.publish({ kind: "resources_list_changed" });

      return {
        content: asTextSummary(`Created note "${note.title}" (${note.id}).`),
        structuredContent: { note },
      };
    },
  );

  server.registerTool(
    "list_notes",
    {
      title: "List notes",
      description:
        "Use this tool when the user wants to see saved notes or find a note id. It returns note summaries (id, title, created time, body preview) and a cursor when more notes are available.",
      inputSchema: listNotesInputSchema,
      outputSchema: listNotesOutputSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ limit, cursor }) => {
      try {
        const page = await env.NOTES.list({ prefix: "note:", limit, cursor });
        const notes: Array<{ id: string; title: string; createdAt: string; bodyPreview: string }> = [];

        for (const key of page.keys) {
          const raw = await env.NOTES.get(key.name, "text");
          if (raw === null) {
            continue;
          }

          const note = parseStoredNote(raw, key.name);
          if (!note) {
            continue;
          }

          notes.push({
            id: note.id,
            title: note.title,
            createdAt: note.createdAt,
            bodyPreview: previewBody(note.body),
          });
        }

        const nextCursor = page.list_complete ? undefined : page.cursor;
        const summary =
          notes.length === 0
            ? "No notes found."
            : `Found ${notes.length} note${notes.length === 1 ? "" : "s"}${page.list_complete ? "." : " (more available)."}`;

        return {
          content: asTextSummary(summary),
          structuredContent: {
            notes,
            ...(nextCursor ? { cursor: nextCursor } : {}),
            listComplete: page.list_complete,
          },
        };
      } catch {
        return toolError("Could not list notes right now. Please try again.", {
          notes: [],
          listComplete: true,
        });
      }
    },
  );

  server.registerTool(
    "get_note",
    {
      title: "Get note",
      description:
        "Use this tool when the user wants to read one specific note by id. It returns the full note. If the id is unknown, use list_notes to find valid note ids.",
      inputSchema: getNoteInputSchema,
      outputSchema: getNoteOutputSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ id }) => {
      try {
        const raw = await env.NOTES.get(noteKey(id), "text");
        if (raw === null) {
          return {
            content: asTextSummary(`No note found with id "${id}". Use list_notes to see available note IDs.`),
            isError: true,
          };
        }

        const note = parseStoredNote(raw, noteKey(id));
        if (!note) {
          return {
            content: asTextSummary(
              `The note "${id}" could not be read because its stored data is invalid. Use list_notes to check available notes.`,
            ),
            isError: true,
          };
        }

        return {
          content: asTextSummary(`Note "${note.title}" (${note.id}).\n\n${note.body}`),
          structuredContent: { note },
        };
      } catch {
        return {
          content: asTextSummary(`Could not read note "${id}" right now. Please try again.`),
          isError: true,
        };
      }
    },
  );

  server.registerTool(
    "delete_note",
    {
      title: "Delete note",
      description:
        "Use this tool when the user wants to permanently delete one specific note by id. This action cannot be undone. If the id is unknown, use list_notes first.",
      inputSchema: deleteNoteInputSchema,
      outputSchema: deleteNoteOutputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ id }) => {
      try {
        const raw = await env.NOTES.get(noteKey(id), "text");
        if (raw === null) {
          return toolError(
            `No note found with id "${id}". Use list_notes to find the note you want to delete.`,
            { deleted: false, id },
          );
        }

        const note = parseStoredNote(raw, noteKey(id));
        await env.NOTES.delete(noteKey(id));
        bus.publish({ kind: "resources_list_changed" });

        return {
          content: asTextSummary(`Deleted note "${note?.title ?? id}" (${id}).`),
          structuredContent: {
            deleted: true,
            id,
            ...(note?.title ? { title: note.title } : {}),
          },
        };
      } catch {
        return toolError(`Could not delete note "${id}" right now. Please try again.`, {
          deleted: false,
          id,
        });
      }
    },
  );

  return server;
}

