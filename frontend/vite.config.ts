import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      strategies: "injectManifest",
      srcDir: "src",
      filename: "sw.ts",
      injectRegister: false,
      injectManifest: { globPatterns: ["**/*.{js,css,html,woff2,png,svg}"] },
      manifest: {
        name: "Chronicle",
        short_name: "Chronicle",
        description: "A life, in everything you've experienced.",
        id: "/",
        start_url: "/",
        display: "standalone",
        background_color: "#f7f4ee",
        theme_color: "#2f4a3a",
        icons: [
          { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
          { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
        shortcuts: [{ name: "Log something", url: "/?log=1" }],
      },
    }),
  ],
  server: { proxy: { "/api": { target: "http://localhost:8000", changeOrigin: false } } },
  test: { environment: "jsdom", globals: false },
} as never);
