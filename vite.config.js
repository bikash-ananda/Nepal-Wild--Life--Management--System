import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { fileURLToPath } from "node:url";

const sourceRoot = fileURLToPath(new URL("./src", import.meta.url));

export default defineConfig({
  plugins: [react()],
  resolve: { alias: { "@": sourceRoot } },
  server: {
    host: "0.0.0.0",
    proxy: {
      ...(process.env.WLMS_DEV_API_PROXY ? { "/api": { target: process.env.WLMS_DEV_API_PROXY, ws: true } } : {}),
      ...(process.env.WLMS_DEV_MEDIA_PROXY ? {
        "/media": {
          target: process.env.WLMS_DEV_MEDIA_PROXY,
          rewrite: (path) => path.replace(/^\/media/, ""),
          configure: (proxy) => proxy.on("proxyRes", (response) => {
            if (response.headers.location?.startsWith("/")) response.headers.location = `/media${response.headers.location}`;
          }),
        },
      } : {}),
    },
  },
  preview: { host: "0.0.0.0" },
});
