import { describe, expect, it } from "vitest";
import worker from "../src/index";

type JsonRpcResponse = {
  jsonrpc: "2.0";
  id: number;
  result?: {
    content?: Array<{ type: string; text?: string }>;
    structuredContent?: {
      greeting?: string;
      timezone?: string;
      iso?: string;
      formatted?: string;
    };
    isError?: boolean;
  };
  error?: {
    message: string;
  };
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

  const response = await worker.fetch(request, {}, createExecutionContext());
  expect(response.status).toBe(200);
  return (await response.json()) as JsonRpcResponse;
}

async function callGreet(name: string): Promise<JsonRpcResponse> {
  return callTool("greet", { name });
}

async function callGetTime(timezone?: string): Promise<JsonRpcResponse> {
  return callTool("get_time", timezone === undefined ? {} : { timezone });
}

describe("step-01 MCP server", () => {
  it("returns the matching greeting for 20 concurrent requests", async () => {
    const names = Array.from({ length: 20 }, (_, index) => `person-${index + 1}`);

    const results = await Promise.all(names.map((name) => callGreet(name)));

    results.forEach((result, index) => {
      const expectedName = names[index];
      expect(result.error).toBeUndefined();
      expect(result.result?.isError).not.toBe(true);
      expect(result.result?.structuredContent?.greeting).toContain(expectedName);

      const text = result.result?.content?.find((item) => item.type === "text")?.text ?? "";
      expect(text).toContain(expectedName);
    });

    const greetings = results.map((result) => result.result?.structuredContent?.greeting ?? "");
    expect(new Set(greetings).size).toBe(20);
  });

  it("returns current UTC time with a Z offset by default", async () => {
    const result = await callGetTime();

    expect(result.error).toBeUndefined();
    expect(result.result?.isError).not.toBe(true);
    expect(result.result?.structuredContent?.timezone).toBe("UTC");
    expect(result.result?.structuredContent?.iso).toMatch(
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/,
    );

    const text = result.result?.content?.find((item) => item.type === "text")?.text ?? "";
    expect(text).toContain("UTC");
  });

  it("returns current time for Asia/Karachi with a +05:00 offset", async () => {
    const result = await callGetTime("Asia/Karachi");

    expect(result.error).toBeUndefined();
    expect(result.result?.isError).not.toBe(true);
    expect(result.result?.structuredContent?.timezone).toBe("Asia/Karachi");
    expect(result.result?.structuredContent?.iso).toMatch(
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+05:00$/,
    );

    const text = result.result?.content?.find((item) => item.type === "text")?.text ?? "";
    expect(text).toContain("Asia/Karachi");
  });

  it("returns a clear error for an invalid timezone", async () => {
    const result = await callGetTime("Mars/Olympus_Mons");

    expect(result.error).toBeUndefined();
    expect(result.result?.isError).toBe(true);
    expect(result.result?.structuredContent?.timezone).toBe("Mars/Olympus_Mons");
    expect(result.result?.structuredContent?.iso).toBe("");

    const text = result.result?.content?.find((item) => item.type === "text")?.text ?? "";
    expect(text).toContain('Invalid timezone "Mars/Olympus_Mons"');
    expect(text).toContain("IANA timezone name");
  });
});
