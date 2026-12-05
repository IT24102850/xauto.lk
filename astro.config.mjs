import { defineConfig } from "astro/config";

export default defineConfig({
  output: "static",
  site: "https://xauto.lk",
  vite: {
    // Local dev: forward /api to the Express backend (same-origin, so auth cookies just work).
    server: { proxy: { "/api": { target: process.env.API_PROXY ?? "http://localhost:4000", changeOrigin: false } } },
    build: {
      rolldownOptions: {
        output: {
          codeSplitting: {
            maxSize: 400 * 1024,
            groups: [
              {
                name: "three",
                test: /node_modules[\\/]three[\\/]/,
                maxSize: 400 * 1024,
              },
              {
                name: "gsap",
                test: /node_modules[\\/]gsap[\\/]/,
                maxSize: 400 * 1024,
              },
            ],
          },
        },
      },
    },
  },
});
