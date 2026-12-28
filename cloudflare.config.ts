import { bindings, defineConfig, exports } from "cf/config";

export default defineConfig({
  worker: {
    name: "sendpost",
    entrypoint: "./src/worker.js",
    exports: { EditorialAlarm: exports.durableObject({ storage: "sqlite" }) },
    compatibilityDate: "2026-12-25",
    env: {
      DB: bindings.d1({ name: "sendpost-editorial" }),
      BRAND_SERVICE: bindings.service({ worker: "sendpost-brand" }),
      SCHEDULER: bindings.durableObject({ worker: "sendpost", exportName: "EditorialAlarm" }),
      TELEGRAM_BOT_TOKEN: bindings.secret(),
      TELEGRAM_OWNER_ID: bindings.secret(),
      TELEGRAM_CHANNEL_ID: bindings.secret(),
      TELEGRAM_WEBHOOK_SECRET: bindings.secret(),
      FREEMODEL_API_KEY: bindings.secret(),
      PANEL_TOKEN_SHA256: bindings.secret(),
    },
    // Outgoing Telegram URLs contain a bot token. Do not retain traces.
    observability: { enabled: false, traces: { enabled: false } },
  },
});
