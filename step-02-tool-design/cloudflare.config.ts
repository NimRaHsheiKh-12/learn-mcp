import { defineConfig, bindings } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig({
  worker: {
    name: "learn-mcp-step-02",
    entrypoint,
    compatibilityDate: "2026-12-18",
    env: {
      NOTES: bindings.kv({ id: "aa624ffe5298444daecaa4ab91e50d67" }),
    },
  },
});
