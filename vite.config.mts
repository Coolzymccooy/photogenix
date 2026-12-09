import { cpSync, existsSync } from "node:fs";
import path from "path";
import { defineConfig, type ResolvedConfig } from "vite";
import react from "@vitejs/plugin-react";

/**
 * IMPORTANT SECURITY NOTE
 * - Never inject API keys into the browser bundle via `define`.
 * - All Gemini calls are proxied through the backend at /api.
 */
export default defineConfig(({ command, mode }) => {
  const excludeLama = command === "build" && mode !== "desktop";
  let resolvedConfig: ResolvedConfig;
  return {
    server: {
      port: 3080,
      host: "0.0.0.0",
      proxy: {
        // Frontend calls /api/* -> backend
        "/api": {
          target: "http://localhost:5051",
          changeOrigin: true,
        },
      },
    },
    // Electron needs relative paths for file:// protocol in production
    base: process.env.ELECTRON === "true" ? "./" : "/",
    build: {
      outDir: "dist",
      emptyOutDir: true,
      copyPublicDir: !excludeLama,
    },
    plugins: [
      react(),
      excludeLama && {
        name: "copy-web-public-assets",
        configResolved(config) {
          resolvedConfig = config;
        },
        writeBundle({ dir }) {
          const { publicDir } = resolvedConfig;
          if (!dir || !publicDir || !existsSync(publicDir)) return;
          const lama = path.join(publicDir, "models", "lama");
          cpSync(publicDir, dir, {
            recursive: true,
            filter: (source) => source !== lama,
          });
        },
      },
    ],
    // ONNX Runtime Web ships its own bundle; esbuild's pre-bundling breaks it ("ke.ic is not a function").
    optimizeDeps: { exclude: ["onnxruntime-web"] },
    resolve: {
      alias: {
        "@": path.resolve(__dirname, "."),
      },
    },
  };
});
