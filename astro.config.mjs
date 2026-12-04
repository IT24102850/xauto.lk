import { defineConfig } from "astro/config";

export default defineConfig({
  output: "static",
  site: "https://xauto.lk",
  vite: {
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
