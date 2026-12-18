import { McpServer } from "@modelcontextprotocol/server";
import * as z from "zod/v4";

const greetInputSchema = z.object({
  name: z
    .string()
    .min(1, "Name is required")
    .max(100, "Name must be 100 characters or fewer")
    .describe("The name of the person to greet"),
});

const greetOutputSchema = z.object({
  greeting: z.string(),
});

const getTimeInputSchema = z.object({
  timezone: z
    .string()
    .min(1, "Timezone must not be empty")
    .max(100, "Timezone must be 100 characters or fewer")
    .optional()
    .describe("Optional IANA timezone name, for example Asia/Karachi or UTC"),
});

const getTimeOutputSchema = z.object({
  timezone: z.string(),
  iso: z.string(),
  formatted: z.string(),
});

type TimeParts = {
  year: string;
  month: string;
  day: string;
  hour: string;
  minute: string;
  second: string;
};

function formatUtcOffset(timezone: string, now: Date, parts: TimeParts): string {
  const asUtcSeconds = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour),
    Number(parts.minute),
    Number(parts.second),
  ) / 1000;
  const nowSeconds = Math.floor(now.getTime() / 1000);
  const offsetMinutes = (asUtcSeconds - nowSeconds) / 60;

  if (!Number.isFinite(offsetMinutes) || !Number.isInteger(offsetMinutes)) {
    throw new Error(`Could not determine a whole-minute UTC offset for timezone "${timezone}"`);
  }

  const maxOffsetMinutes = 14 * 60;
  if (Math.abs(offsetMinutes) > maxOffsetMinutes) {
    throw new Error(`UTC offset out of range for timezone "${timezone}"`);
  }

  if (offsetMinutes === 0) {
    return "Z";
  }

  const sign = offsetMinutes > 0 ? "+" : "-";
  const absoluteMinutes = Math.abs(offsetMinutes);
  const hours = String(Math.floor(absoluteMinutes / 60)).padStart(2, "0");
  const minutes = String(absoluteMinutes % 60).padStart(2, "0");
  return `${sign}${hours}:${minutes}`;
}

function formatTime(timezone: string): { iso: string; formatted: string } {
  const now = new Date();

  // Validate the timezone by attempting to format with it.
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    dateStyle: "full",
    timeStyle: "long",
  });

  const partsFormatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });

  const parts = partsFormatter.formatToParts(now);
  const get = (type: Intl.DateTimeFormatPartTypes): string => {
    const value = parts.find((part) => part.type === type)?.value;
    if (value === undefined) {
      throw new Error(`Missing ${type} in formatted time for timezone "${timezone}"`);
    }
    return value;
  };

  const timeParts: TimeParts = {
    year: get("year"),
    month: get("month"),
    day: get("day"),
    hour: get("hour"),
    minute: get("minute"),
    second: get("second"),
  };

  // Build an ISO 8601 timestamp for the named timezone, including its UTC offset.
  const offset = formatUtcOffset(timezone, now, timeParts);
  const iso = `${timeParts.year}-${timeParts.month}-${timeParts.day}T${timeParts.hour}:${timeParts.minute}:${timeParts.second}${offset}`;

  return {
    iso,
    formatted: formatter.format(now),
  };
}

export function createServer(): McpServer {
  // A new server is created for every request so no request state is shared.
  const server = new McpServer({
    name: "learn-mcp-step-01",
    version: "0.0.1",
  });

  server.registerTool(
    "greet",
    {
      title: "Greet",
      description:
        "Use this tool when the user wants a friendly greeting. It returns a greeting addressed to the provided name.",
      inputSchema: greetInputSchema,
      outputSchema: greetOutputSchema,
      annotations: {
        readOnlyHint: true,
        idempotentHint: true,
        openWorldHint: false,
        destructiveHint: false,
      },
    },
    async ({ name }) => {
      const greeting = `Hello, ${name}! Welcome to the Stockroom MCP server.`;
      return {
        content: [{ type: "text", text: greeting }],
        structuredContent: { greeting },
      };
    },
  );

  server.registerTool(
    "get_time",
    {
      title: "Get time",
      description:
        "Use this tool when the user asks for the current time. It returns the current time in UTC by default, or in a specific IANA timezone when one is provided.",
      inputSchema: getTimeInputSchema,
      outputSchema: getTimeOutputSchema,
      annotations: {
        readOnlyHint: true,
        idempotentHint: false,
        openWorldHint: false,
        destructiveHint: false,
      },
    },
    async ({ timezone }) => {
      const resolvedTimezone = timezone ?? "UTC";

      try {
        const { iso, formatted } = formatTime(resolvedTimezone);
        const text = `Current time in ${resolvedTimezone}: ${formatted}`;
        return {
          content: [{ type: "text", text }],
          structuredContent: {
            timezone: resolvedTimezone,
            iso,
            formatted,
          },
        };
      } catch (error) {
        const message =
          error instanceof RangeError
            ? `Invalid timezone "${resolvedTimezone}". Use an IANA timezone name such as "UTC", "Asia/Karachi", or "America/New_York".`
            : `Could not determine the current time for timezone "${resolvedTimezone}".`;
        return {
          content: [{ type: "text", text: message }],
          structuredContent: {
            timezone: resolvedTimezone,
            iso: "",
            formatted: message,
          },
          isError: true,
        };
      }
    },
  );

  return server;
}
