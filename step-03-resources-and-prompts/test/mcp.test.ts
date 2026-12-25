/// <reference types="@cloudflare/vitest-plugin/types" />

import { describe, expect, it } from "vitest";
import { env } from "cloudflare:test";
import worker, { resourceEventBus } from "../src/index";

type JsonRpcResponse = {
  jsonrpc: "2.0";
  id: number;
  result?: Record<string, unknown>;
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

async function callMcp(
  method: string,
  params: Record<string, unknown>,
  id = 1,
): Promise<JsonRpcResponse> {
  const headers: Record<string, string> = {
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
    "mcp-protocol-version": "2026-07-28",
    "mcp-method": method,
  };

  if (method === "resources/read" && typeof params.uri === "string") {
    headers["mcp-name"] = params.uri;
  }
  if (method === "prompts/get" && typeof params.name === "string") {
    headers["mcp-name"] = params.name;
  }

  const request = new Request("https://example.com/mcp", {
    method: "POST",
    headers,
    body: JSON.stringify({
      jsonrpc: "2.0",
      id,
      method,
      params: {
        ...params,
        _meta: {
          "io.modelcontextprotocol/protocolVersion": "2026-07-28",
          "io.modelcontextprotocol/clientCapabilities": {},
        },
      },
    }),
  });

  const response = await worker.fetch(request, env, createExecutionContext());
  const body = await response.text();
  expect(response.status, body).toBe(200);
  return JSON.parse(body) as JsonRpcResponse;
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
  const body = await response.text();
  expect(response.status, body).toBe(200);
  return JSON.parse(body) as JsonRpcResponse;
}

async function clearNotes(): Promise<void> {
  const listed = await env.NOTES.list({ prefix: "note:" });
  await Promise.all(listed.keys.map((key: { name: string }) => env.NOTES.delete(key.name)));
}

function textOf(result: JsonRpcResponse): string {
  const content = (result.result?.content as Array<{ type: string; text?: string }> | undefined) ?? [];
  return content.find((item) => item.type === "text")?.text ?? "";
}

describe("step-03 notes MCP tools", () => {
  it("creates a note and returns structured content", async () => {
    await clearNotes();

    const result = await callTool("create_note", {
      title: "First note",
      body: "Remember to buy milk.",
    });

    expect(result.error).toBeUndefined();
    expect(result.result?.isError).not.toBe(true);
    const structured = result.result?.structuredContent as { note?: Note } | undefined;
    const note = structured?.note;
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
    const structured = result.result?.structuredContent as { note?: Note } | undefined;
    expect(structured?.note).toEqual({
      id: "abc",
      title: "Hello",
      body: "Full body",
      createdAt: "2026-01-03T00:00:00.000Z",
    });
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

describe("step-03 resources and prompts", () => {
  it("lists notes as resources with note:// URIs", async () => {
    await clearNotes();
    await env.NOTES.put(
      "note:abc",
      JSON.stringify({ id: "abc", title: "Hello", body: "Full body", createdAt: "2026-01-03T00:00:00.000Z" }),
    );

    const result = await callMcp("resources/list", {});

    expect(result.error).toBeUndefined();
    const resources = (result.result?.resources as Array<Record<string, unknown>> | undefined) ?? [];
    expect(resources).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          uri: "note://abc",
          name: "Hello",
          mimeType: "text/plain; charset=utf-8",
        }),
      ]),
    );
  });

  it("exposes a note://{id} resource template", async () => {
    await clearNotes();

    const result = await callMcp("resources/templates/list", {});

    expect(result.error).toBeUndefined();
    const templates = (result.result?.resourceTemplates as Array<Record<string, unknown>> | undefined) ?? [];
    expect(templates).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: "note",
          uriTemplate: "note://{id}",
        }),
      ]),
    );
  });

  it("reads a note resource by note:// URI", async () => {
    await clearNotes();
    await env.NOTES.put(
      "note:abc",
      JSON.stringify({ id: "abc", title: "Hello", body: "Full body", createdAt: "2026-01-03T00:00:00.000Z" }),
    );

    const result = await callMcp("resources/read", { uri: "note://abc" });

    expect(result.error).toBeUndefined();
    const contents = (result.result?.contents as Array<Record<string, unknown>> | undefined) ?? [];
    expect(contents[0]).toMatchObject({
      uri: "note://abc",
      mimeType: "text/plain; charset=utf-8",
    });
    expect(String(contents[0]?.text)).toContain("Full body");
    expect(String(contents[0]?.text)).toContain("Hello");
  });

  it("returns summarize_notes prompt with optional tag argument", async () => {
    await clearNotes();

    const result = await callMcp("prompts/get", {
      name: "summarize_notes",
      arguments: { tag: "pricing" },
    });

    expect(result.error).toBeUndefined();
    expect(result.result?.description).toEqual(expect.any(String));
    const messages = (result.result?.messages as Array<{ role: string; content: { type: string; text: string } }> | undefined) ?? [];
    expect(messages[0]?.role).toBe("user");
    expect(messages[0]?.content.type).toBe("text");
    expect(messages[0]?.content.text).toContain("pricing");
    expect(messages[0]?.content.text).toContain("list_notes");
    expect(messages[0]?.content.text).toContain("note://{id}");
  });

  it("returns summarize_notes prompt when tag is omitted", async () => {
    await clearNotes();

    const result = await callMcp("prompts/get", {
      name: "summarize_notes",
      arguments: {},
    });

    expect(result.error).toBeUndefined();
    const messages = (result.result?.messages as Array<{ role: string; content: { type: string; text: string } }> | undefined) ?? [];
    expect(messages[0]?.content.text).toContain("Summarize the notes as a whole.");
    expect(messages[0]?.content.text).not.toContain('related to ""');
  });

  it("treats empty summarize_notes tag as omitted", async () => {
    await clearNotes();

    const result = await callMcp("prompts/get", {
      name: "summarize_notes",
      arguments: { tag: "   " },
    });

    expect(result.error).toBeUndefined();
    const messages = (result.result?.messages as Array<{ role: string; content: { type: string; text: string } }> | undefined) ?? [];
    expect(messages[0]?.content.text).toContain("Summarize the notes as a whole.");
  });
});

async function openResourceListListen() {
  const request = new Request("https://example.com/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "text/event-stream",
      "mcp-protocol-version": "2026-07-28",
      "mcp-method": "subscriptions/listen",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 99,
      method: "subscriptions/listen",
      params: {
        notifications: { resourcesListChanged: true },
        _meta: {
          "io.modelcontextprotocol/protocolVersion": "2026-07-28",
          "io.modelcontextprotocol/clientCapabilities": {},
        },
      },
    }),
  });

  const response = await worker.fetch(request, env, createExecutionContext());
  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toContain("text/event-stream");
  if (response.body === null) throw new Error("Expected an SSE response body");

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  return {
    async next(): Promise<string> {
      while (!buffer.includes("\n\n")) {
        const { done, value } = await reader.read();
        if (done) throw new Error("SSE stream closed before the next frame");
        buffer += decoder.decode(value, { stream: true });
      }
      const boundary = buffer.indexOf("\n\n");
      const frame = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + 2);
      return frame;
    },
    close: () => reader.cancel(),
  };
}

describe("step-03 resource list notifications", () => {
  it("delivers resources/list_changed to a separate subscriptions/listen request after create_note and delete_note", async () => {
    await clearNotes();
    const frames = await openResourceListListen();

    try {
      const ack = await frames.next();
      expect(ack).toContain("notifications/subscriptions/acknowledged");
      expect(ack).toContain("resourcesListChanged");

      const created = await callTool("create_note", { title: "Notify", body: "Body" });
      expect(created.result?.isError).not.toBe(true);
      const noteId = (created.result?.structuredContent as { note?: Note } | undefined)?.note?.id;
      expect(noteId).toEqual(expect.any(String));

      const createdFrame = await frames.next();
      expect(createdFrame).toContain("notifications/resources/list_changed");
      expect(createdFrame).toContain("io.modelcontextprotocol/subscriptionId");

      const deleted = await callTool("delete_note", { id: noteId ?? "" });
      expect(deleted.result?.isError).not.toBe(true);

      const deletedFrame = await frames.next();
      expect(deletedFrame).toContain("notifications/resources/list_changed");
      expect(deletedFrame).toContain("io.modelcontextprotocol/subscriptionId");
    } finally {
      await frames.close();
    }
  });

  it("publishes resources_list_changed only after successful create_note and delete_note", async () => {
    await clearNotes();
    const events: string[] = [];
    const unsubscribe = resourceEventBus.subscribe((event) => events.push(event.kind));

    try {
      const invalidCreate = await callTool("create_note", { title: "", body: "x" });
      expect(invalidCreate.result?.isError).toBe(true);
      expect(events).toEqual([]);

      const created = await callTool("create_note", { title: "Bus", body: "Body" });
      expect(created.result?.isError).not.toBe(true);
      const noteId = (created.result?.structuredContent as { note?: Note } | undefined)?.note?.id ?? "";
      expect(events).toEqual(["resources_list_changed"]);

      await callMcp("resources/list", {});
      await callTool("list_notes", { limit: 10 });
      await callTool("get_note", { id: noteId });
      expect(events).toEqual(["resources_list_changed"]);

      const missingDelete = await callTool("delete_note", { id: "missing-id" });
      expect(missingDelete.result?.isError).toBe(true);
      expect(events).toEqual(["resources_list_changed"]);

      const deleted = await callTool("delete_note", { id: noteId });
      expect(deleted.result?.isError).not.toBe(true);
      expect(events).toEqual(["resources_list_changed", "resources_list_changed"]);
    } finally {
      unsubscribe();
    }
  });
});
