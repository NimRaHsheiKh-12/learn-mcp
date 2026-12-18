import { createMcpHandler } from "agents/mcp/server";
import { createServer } from "./server";

// The handler is created once at module scope. It holds no request-specific state.
// For each MCP request, createServer() builds a fresh McpServer and registers tools.
const mcpHandler = createMcpHandler(createServer, {
  route: "/mcp",
  responseMode: "json",
});

export default {
  async fetch(request: Request, env: unknown, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/") {
      return new Response(
        "learn-mcp-step-01 is running. Connect your MCP client to /mcp.",
        {
          status: 200,
          headers: { "content-type": "text/plain; charset=utf-8" },
        },
      );
    }

    return mcpHandler(request, env, ctx);
  },
} satisfies ExportedHandler;
