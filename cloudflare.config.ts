import { bindings, defineConfig, triggers } from "cf/config";

export default defineConfig({
  worker: {
    name: "sendpost",
    entrypoint: "./src/index.js",
    compatibilityDate: "2026-12-25",
    env: {
      DB: bindings.d1({ name: "sendpost-editorial" }),
      TELEGRAM_BOT_TOKEN: bindings.secret(),
      TELEGRAM_OWNER_ID: bindings.secret(),
      TELEGRAM_CHANNEL_ID: bindings.secret(),
      TELEGRAM_WEBHOOK_SECRET: bindings.secret(),
      FREEMODEL_API_KEY: bindings.secret(),
      FREEMODEL_MODEL: bindings.secret(),
    },
    triggers: [triggers.scheduled({ schedule: "0 5,12,18 * * *" })],
    // Outgoing Telegram URLs contain a bot token. Do not retain traces.
    observability: { enabled: false, traces: { enabled: false } },
  },
});
