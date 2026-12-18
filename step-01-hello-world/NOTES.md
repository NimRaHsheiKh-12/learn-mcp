Live MCP endpoint: https://learn-mcp-step-01.nimra-automation.workers.dev/mcp
Root health URL: https://learn-mcp-step-01.nimra-automation.workers.dev

## What this MCP server does

This is a minimal remote MCP server for Step 01 (Stockroom "hello world" proof). It exposes a Streamable HTTP MCP endpoint at `/mcp` on a Cloudflare Worker. An MCP client (Claude, ChatGPT, or MCP Inspector) can connect to that URL, list tools, and call them. The root path (`/`) returns a plain-text status message.

## Tools

- `greet` (read-only, idempotent)
  - Input: required `name` string (1-100 chars).
  - Behavior: returns a friendly greeting addressed to `name`.
  - Output: text content plus structured content `{ "greeting": "Hello, <name>! Welcome to the Stockroom MCP server." }`.

- `get_time` (read-only, not idempotent)
  - Input: optional `timezone` string (IANA name, e.g. `UTC`, `Asia/Karachi`, `America/New_York`; 1-100 chars when provided).
  - Behavior: returns the current time in UTC by default, or in the requested IANA timezone.
  - Output: text summary plus structured content `{ timezone, iso, formatted }`.
  - `iso` is an ISO 8601 timestamp including the timezone UTC offset (UTC ends with `Z`; `Asia/Karachi` ends with `+05:00`).
  - Errors: invalid IANA timezone returns `isError: true` with a clear message telling the caller to use an IANA timezone name. If a UTC offset cannot be determined safely, the tool returns `isError: true` instead of guessing.

## Technology stack

- TypeScript (strict), ES modules
- Cloudflare Workers (Worker name: `learn-mcp-step-01`, `cloudflare.config.ts`)
- Cloudflare CLI (`cf`) for dev/deploy/types (`cf dev`, `cf deploy`, `cf workers types`)
- MCP transport: Streamable HTTP at `/mcp`
- MCP server: `createMcpHandler` from `agents/mcp/server` with MCP SDK v2 (`@modelcontextprotocol/server`)
- Validation/schemas: Zod v4 (`z.object(...)` for every tool input/output schema)
- Build/tooling: Vite 7 + `@cloudflare/vite-plugin` v2, TypeScript 7 (`tsc --noEmit`), `@types/node`
- Tests: Vitest 4 + `@cloudflare/vitest-plugin` (Workers runtime)

## Important implementation decisions

- Stateless per-request server: the MCP handler is created once at module scope, but it receives a factory that calls `createServer()` for each request. `createServer()` creates a new `McpServer` and registers tools per request, so no request/user state is stored in module scope.
- Typed, tight schemas: both tools use Zod v4 object schemas with required/optional fields, length limits, and descriptions so the model sees clear input contracts.
- Structured + text responses: tool handlers return human-readable text content and matching `structuredContent`.
- Correct time semantics: `get_time` formats time parts in the requested IANA zone, then computes the UTC offset by comparing zoned wall-clock time to the actual instant. It emits `Z` for zero offset and `±HH:MM` otherwise; it throws (and returns a tool error) when an offset cannot be determined as a whole-minute, in-range value.
- Minimal surface: only `/` (status text) and `/mcp` (MCP handler) are exposed; no auth, no database, no in-memory session state.

## How to run, test, and deploy

- Install: `npm install`
- Run locally: `npm run dev` (runs `cf dev`) and use the local `/mcp` URL it prints.
- Test: `npm test` (runs `vitest run` in the Workers runtime).
- Deploy: sign in with `npx cf auth login` (browser approval), then run `npm run deploy` (`cf deploy`). The deployed MCP endpoint is `https://learn-mcp-step-01.nimra-automation.workers.dev/mcp`.

## Local testing and MCP Inspector results

- Local dev server started with `npm run dev` and served the MCP endpoint at `/mcp`.
- MCP Inspector: connected Inspector to the local/deployed `/mcp` URL, listed tools, and called `greet` and `get_time`. Both tools returned expected results.
- Root check: `GET /` returns `learn-mcp-step-01 is running. Connect your MCP client to /mcp.` (covered by automated test).

## Automated test results

Passed (Vitest, full suite): **2 test files, 5 tests passed**.

- `test/index.test.ts` (1): `GET /` returns plain-text status message.
- `test/mcp.test.ts` (4):
  - `greet` returns matching greeting for 20 concurrent requests (per-request isolation).
  - `get_time` default returns UTC ISO 8601 timestamp ending with `Z`.
  - `get_time` with `Asia/Karachi` returns ISO 8601 timestamp ending with `+05:00`.
  - `get_time` with invalid timezone returns `isError: true` and a clear IANA-timezone error message.

Command run: `npm test` (`vitest run`) — 5/5 passed.

## Cloudflare deployment and public MCP endpoint

- Worker: `learn-mcp-step-01`
- Root health URL: `https://learn-mcp-step-01.nimra-automation.workers.dev`
- Public MCP endpoint: `https://learn-mcp-step-01.nimra-automation.workers.dev/mcp`
- Deploy command: `npm run deploy` (`cf deploy`) after `npx cf auth login` (browser approval by user).
- Verification: deployed and tested successfully; MCP endpoint reachable and tools callable.

## Claude and ChatGPT connection and tool testing

- Connected the deployed `/mcp` URL as a custom connector in Claude (Customize → Connectors) and as a custom MCP server in ChatGPT.
- Claude: connected successfully, listed tools, and tested both `greet` and `get_time` successfully (including calling `greet` with a name and `get_time` for the current time). Screenshot saved in this folder as `claude.png`.
- ChatGPT: connected successfully, listed tools, and tested both `greet` and `get_time` successfully. Screenshot saved in this folder as `chatgpt.png`.
- Result: both clients connected to the live MCP endpoint and both tools (`greet`, `get_time`) worked as expected.

## Reflection

- What I learned: I learned how a remote MCP server exposes tools over Streamable HTTP and how Claude/ChatGPT can call them through a deployed `/mcp` endpoint.
- What was hard and how I got past it: Understanding stateless per-request handling and correct timezone offsets was tricky, but I got past it by following the handler pattern and adding tests for UTC, Asia/Karachi, and invalid timezones.
- What I will learn next on my own: I will learn how to design better tool schemas and add the next MCP primitives (resources and prompts) in Step 02/03.
