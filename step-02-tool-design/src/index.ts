import { createMcpHandler } from "agents/mcp/server";
import { createServer, type Env } from "./server";

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/") {
      return new Response(
        "learn-mcp-step-02 is running. Connect your MCP client to /mcp.",
        {
          status: 200,
          headers: { "content-type": "text/plain; charset=utf-8" },
        },
      );
    }

    // Build the handler per request so the MCP server factory can close over this request's env.
    // createServer(env) builds a fresh McpServer for each request and holds no shared request state.
    const mcpHandler = createMcpHandler(() => createServer(env), {
      route: "/mcp",
      responseMode: "json",
    });

    return mcpHandler(request, env, ctx);
  },
} satisfies ExportedHandler<Env>;
