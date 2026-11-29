import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { defineConfig } from "vite";

// BP-OFFLINE: writes dist/sw.js from pwa/sw-template.js with this build's app shell (index.html, the entry chunk, its
// static imports and styles, the manifest and icons) and a version derived from those file names, so each release
// installs a fresh cache and drops the previous one. Screen chunks are cached on first use instead.
function serviceWorker() {
  return {
    name: "nsure-service-worker",
    apply: "build",
    generateBundle(_, bundle) {
      const files = new Set([
        "/",
        "/index.html",
        "/manifest.webmanifest",
        "/brand/icon-192.png",
        "/brand/icon-512.png",
        "/brand/nsure-life-mark.svg",
      ]);
      const add = (name) => {
        const chunk = bundle[name];
        if (!chunk || files.has("/" + name)) return;
        files.add("/" + name);
        if (chunk.type === "chunk") {
          chunk.imports.forEach(add);
          chunk.viteMetadata?.importedCss?.forEach((css) =>
            files.add("/" + css),
          );
        }
      };
      Object.values(bundle)
        .filter((file) => file.type === "chunk" && file.isEntry)
        .forEach((entry) => add(entry.fileName));
      const shell = [...files].sort();
      const version = createHash("sha256")
        .update(shell.join("\n"))
        .digest("hex")
        .slice(0, 12);
      const source = readFileSync(
        new URL("./pwa/sw-template.js", import.meta.url),
        "utf8",
      )
        .replace("__NSURE_SW_VERSION__", version)
        .replace("__NSURE_SW_SHELL__", JSON.stringify(shell, null, 2));
      this.emitFile({ type: "asset", fileName: "sw.js", source });
    },
  };
}

export default defineConfig({
  plugins: [serviceWorker()],
  server: {
    host: "127.0.0.1",
    // Nsure has its own ports so it never collides with MIPAS (5173 / 8080) on the same machine.
    // NSURE_FE_PORT lets each local insurer installation run its own frontend (deploy/run-insurer.ps1).
    port: Number(process.env.NSURE_FE_PORT || 5180),
    strictPort: true,
    proxy: {
      "/api": {
        target: process.env.NSURE_API_URL || "http://127.0.0.1:8091",
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, ""),
        configure: (proxy) => {
          proxy.on("proxyReq", (proxyReq) => {
            proxyReq.removeHeader("origin");
          });
        },
      },
    },
  },
  build: {
    rollupOptions: {
      // Motion's React-server boundary directive is irrelevant to this client-only SPA.
      onwarn(warning, warn) {
        if (
          warning.code === "MODULE_LEVEL_DIRECTIVE" &&
          warning.message.includes("use client")
        )
          return;
        warn(warning);
      },
      output: {
        manualChunks(id) {
          if (!id.includes("node_modules")) return;
          if (
            /\/(motion|framer-motion|motion-dom|motion-utils|animejs)\//.test(
              id,
            )
          )
            return "animation";
          if (/\/(react|react-dom|scheduler)\//.test(id)) return "react-vendor";
          // Icons are shared by every page, so they cache apart from the app's own code.
          if (/\/lucide-react\//.test(id)) return "icons";
        },
      },
    },
  },
});
