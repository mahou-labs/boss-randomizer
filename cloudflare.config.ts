import { defineConfig } from "cf/config";

export default defineConfig({
  worker: {
    name: "boss-randomizer",
    compatibilityDate: "2026-12-01",
    // No entrypoint: an assets-only Worker. Requests are served straight from
    // the asset store and never run Worker code, so they are free and unmetered.
    // Serve only from the custom domains, with no *.workers.dev or preview copies.
    workersDev: false,
    previewUrls: false,
    domains: ["bossrandomizer.com", "www.bossrandomizer.com"],
  },
});
