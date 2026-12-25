import * as z from "zod/v4";

export const badCreateNoteTool = {
  name: "note",
  config: {
    title: "Note",
    description: "Handles notes.",
    inputSchema: z.object({
      title: z.string().optional(),
      body: z.string().optional(),
      data: z.string().optional(),
    }),
  },
  async handler(input: { title?: string; body?: string; data?: string }) {
    const note = {
      id: Date.now(),
      title: input.title,
      body: input.body ?? input.data,
      createdAt: new Date().toString(),
    };

    return {
      content: [{ type: "text" as const, text: "OK " + JSON.stringify(note) }],
    };
  },
};
