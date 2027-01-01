import { resolve } from "node:path";
import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

const projectRoot = resolve(process.cwd(), "projects/codebase-onboarding-copilot");

export default defineConfig({
  root: resolve(projectRoot, "client"),
  plugins: [react()],
  server: {
    host: "127.0.0.1",
    port: 5174,
    proxy: {
      "/api": "http://127.0.0.1:3002",
    },
  },
  build: {
    outDir: resolve(projectRoot, "dist"),
    emptyOutDir: true,
  },
  test: {
    environment: "node",
    include: ["../server/**/*.test.ts"],
  },
});
