import react from "@vitejs/plugin-react"
import { fileURLToPath } from "node:url"
import { defineConfig } from "vite"
import { sdkTesterApiPlugin } from "./server/plugin.js"

const root = (path: string) => fileURLToPath(new URL(path, import.meta.url))

export default defineConfig({
  resolve: {
    alias: {
      "@miragari/ai-media-router-core": root("../../packages/core/src/index.ts"),
      "@miragari/ai-media-router-client": root("../../packages/client/src/index.ts"),
      "@miragari/ai-media-router": root("../../packages/providers/src/index.ts"),
    },
  },
  plugins: [react(), sdkTesterApiPlugin()],
  server: {
    host: "127.0.0.1",
  },
})
