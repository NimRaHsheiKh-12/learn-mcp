import { describe, expect, it } from "vitest";
import worker from "../src/index";

function createExecutionContext(): ExecutionContext {
  return {
    waitUntil() {},
    passThroughOnException() {},
    props: {},
  } as unknown as ExecutionContext;
}

describe("step-01 worker", () => {
  it("serves a plain-text status message at /", async () => {
    const request = new Request("https://example.com/");
    const response = await worker.fetch(request, {}, createExecutionContext());

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/plain");
    await expect(response.text()).resolves.toBe(
      "learn-mcp-step-01 is running. Connect your MCP client to /mcp.",
    );
  });
});
