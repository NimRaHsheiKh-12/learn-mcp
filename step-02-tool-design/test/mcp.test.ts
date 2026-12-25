/// <reference types="@cloudflare/vitest-plugin/types" />

import { describe, expect, it } from "vitest";
import { env } from "cloudflare:test";
import worker from "../src/index";

type JsonRpcResponse = {
  jsonrpc: "2.0";
  id: number;
  result?: {
    content?: Array<{ type: string; text?: string }>;
    structuredContent?: Record<string, unknown>;
    isError?: boolean;
  };
  error?: {
    message: string;
  };
};

type Note = {
  id: string;
  title: string;
  body: string;
  createdAt: string;
};

function createExecutionContext(): ExecutionContext {
  return {
    waitUntil() {},
    passThroughOnException() {},
    props: {},
  } as unknown as ExecutionContext;
}

async function callTool(
  name: string,
  args: Record<string, unknown>,
): Promise<JsonRpcResponse> {
  const request = new Request("https://example.com/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "mcp-protocol-version": "2026-07-28",
      "mcp-method": "tools/call",
      "mcp-name": name,
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: {
        name,
        arguments: args,
        _meta: {
          "io.modelcontextprotocol/protocolVersion": "2026-07-28",
          "io.modelcontextprotocol/clientCapabilities": {},
        },
      },
    }),
  });

  const response = await worker.fetch(request, env, createExecutionContext());
  expect(response.status).toBe(200);
  return (await response.json()) as JsonRpcResponse;
}

async function clearNotes(): Promise<void> {
  const listed = await env.NOTES.list({ prefix: "note:" });
  await Promise.all(listed.keys.map((key: { name: string }) => env.NOTES.delete(key.name)));
}

function textOf(result: JsonRpcResponse): string {
  return result.result?.content?.find((item) => item.type === "text")?.text ?? "";
}

describe("step-02 notes MCP tools", () => {
  it("creates a note and returns structured content", async () => {
    await clearNotes();

    const result = await callTool("create_note", {
      title: "First note",
      body: "Remember to buy milk.",
    });

    expect(result.error).toBeUndefined();
    expect(result.result?.isError).not.toBe(true);
    const note = result.result?.structuredContent?.note as Note | undefined;
    expect(note?.title).toBe("First note");
    expect(note?.body).toBe("Remember to buy milk.");
    expect(note?.id).toEqual(expect.any(String));
    expect(note?.createdAt).toEqual(expect.any(String));
    expect(textOf(result)).toContain("Created note");

    const stored = await env.NOTES.get(`note:${note?.id}`, "text");
    expect(stored).toContain("Remember to buy milk.");
  });

  it("lists notes with summaries and cursor metadata", async () => {
    await clearNotes();
    await env.NOTES.put(
      "note:1",
      JSON.stringify({ id: "1", title: "A", body: "Alpha body", createdAt: "2026-01-01T00:00:00.000Z" }),
    );
    await env.NOTES.put(
      "note:2",
      JSON.stringify({ id: "2", title: "B", body: "Beta body", createdAt: "2026-01-02T00:00:00.000Z" }),
    );

    const result = await callTool("list_notes", { limit: 10 });

    expect(result.error).toBeUndefined();
    expect(result.result?.isError).not.toBe(true);
    const structured = result.result?.structuredContent as
      | { notes?: Array<{ id: string; title: string; bodyPreview: string }>; listComplete?: boolean }
      | undefined;
    expect(structured?.listComplete).toBe(true);
    expect(structured?.notes?.map((note) => note.id).sort()).toEqual(["1", "2"]);
    expect(structured?.notes?.every((note) => typeof note.bodyPreview === "string")).toBe(true);
    expect(textOf(result)).toContain("Found 2 notes");
  });

  it("gets a note by id", async () => {
    await clearNotes();
    await env.NOTES.put(
      "note:abc",
      JSON.stringify({ id: "abc", title: "Hello", body: "Full body", createdAt: "2026-01-03T00:00:00.000Z" }),
    );

    const result = await callTool("get_note", { id: "abc" });

    expect(result.error).toBeUndefined();
    expect(result.result?.isError).not.toBe(true);
    const note = result.result?.structuredContent?.note as Note | undefined;
    expect(note).toEqual({ id: "abc", title: "Hello", body: "Full body", createdAt: "2026-01-03T00:00:00.000Z" });
    expect(textOf(result)).toContain("Full body");
  });

  it("returns a recoverable error when getting a missing note", async () => {
    await clearNotes();

    const result = await callTool("get_note", { id: "missing-id" });

    expect(result.error).toBeUndefined();
    expect(result.result?.isError).toBe(true);
    expect(textOf(result)).toContain('No note found with id "missing-id"');
    expect(textOf(result)).toContain("list_notes");
  });

  it("deletes an existing note", async () => {
    await clearNotes();
    await env.NOTES.put(
      "note:del-1",
      JSON.stringify({ id: "del-1", title: "Delete me", body: "bye", createdAt: "2026-01-04T00:00:00.000Z" }),
    );

    const result = await callTool("delete_note", { id: "del-1" });

    expect(result.error).toBeUndefined();
    expect(result.result?.isError).not.toBe(true);
    expect(result.result?.structuredContent).toMatchObject({ deleted: true, id: "del-1", title: "Delete me" });
    expect(await env.NOTES.get("note:del-1")).toBeNull();
    expect(textOf(result)).toContain("Deleted note");
  });

  it("returns a recoverable error when deleting a missing note", async () => {
    await clearNotes();

    const result = await callTool("delete_note", { id: "missing-id" });

    expect(result.error).toBeUndefined();
    expect(result.result?.isError).toBe(true);
    expect(result.result?.structuredContent).toMatchObject({ deleted: false, id: "missing-id" });
    expect(textOf(result)).toContain('No note found with id "missing-id"');
    expect(textOf(result)).toContain("list_notes");
  });

  it("returns a clear validation error for invalid create_note input", async () => {
    await clearNotes();

    const result = await callTool("create_note", { title: "", body: "x" });

    expect(result.error).toBeUndefined();
    expect(result.result?.isError).toBe(true);
    expect(textOf(result).toLowerCase()).toContain("title");
  });

  it("handles concurrent creates without losing notes", async () => {
    await clearNotes();

    const results = await Promise.all(
      Array.from({ length: 10 }, (_, index) =>
        callTool("create_note", { title: `Note ${index}`, body: `Body ${index}` }),
      ),
    );

    for (const result of results) {
      expect(result.error).toBeUndefined();
      expect(result.result?.isError).not.toBe(true);
    }

    const listed = await callTool("list_notes", { limit: 20 });
    const structured = listed.result?.structuredContent as { notes?: Array<{ title: string }> } | undefined;
    expect(structured?.notes).toHaveLength(10);
  });
});
