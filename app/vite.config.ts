import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { readFile } from "node:fs/promises";

const snapshotName = "__rift_preview_snapshot.json";

async function readLocalSnapshot() {
  try {
    return await readFile(new URL("../snapshots/violetad-81583-offline.json", import.meta.url));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss(), {
    name: "local-preview-snapshot",
    apply: (_config, { mode }) => mode !== "desktop" && mode !== "public-web",
    async generateBundle() {
      const source = await readLocalSnapshot();
      if (source) this.emitFile({ type: "asset", fileName: snapshotName, source });
    },
    configureServer(server) {
      server.middlewares.use(`/${snapshotName}`, async (_request, response, next) => {
        try {
          const data = await readLocalSnapshot();
          if (!data) {
            response.statusCode = 404;
            response.end();
            return;
          }
          response.setHeader("Content-Type", "application/json");
          response.setHeader("Cache-Control", "no-store");
          response.end(data);
        } catch (error) {
          next(error);
        }
      });
    },
  }],
  server: {
    host: "127.0.0.1",
    port: 1420,
    strictPort: true,
    watch: { ignored: ["**/src-tauri/**"] },
  },
  clearScreen: false,
});
