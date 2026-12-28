import {bindings,defineConfig,exports} from "cf/config";
export default defineConfig({
  worker: {
    name: "sendpost-brand",
    entrypoint: "./dist/worker.js",
    exports: {BrandRenderer: exports.durableObject({storage:"sqlite"})},
    compatibilityDate: "2026-12-25",
    compatibilityFlags: ["nodejs_compat"],
    env: {
      RENDERER: bindings.durableObject({worker:"sendpost-brand",exportName:"BrandRenderer"}),
      PANEL_TOKEN_SHA256: bindings.secret(),
    },
    // The existing private branding protocol uses request signatures.
    // Avoid retaining request headers or data from uploaded photographs.
    observability: {enabled:false,traces:{enabled:false}},
  },
});
