# SendPost Cloudflare branding service

The editorial Worker still calls the same private /internal/brand endpoint.
This service replaces the VPS-only image renderer with a Free-plan-compatible
SQLite Durable Object. It uses local JS/WASM codecs, not the metered Cloudflare
Images service. It never stores photos, delegates image generation, or changes
the editorial provider budget.

## Build and validate

Node 24. From this directory run npm ci --ignore-scripts, npm test, npm run build
and npm run test:runtime.

The build produces dist/worker.js and dist/webp_dec.wasm (the latter must be
uploaded as a compiled WASM module). The Workerd test uses the newest
compatibility date supported by its pinned local binary; production is verified
separately against the deployed compatibility date.

Deploy as sendpost-brand with its own SQLite Durable Object class and
only the existing PANEL_TOKEN_SHA256 secret. Do not copy a live bot token,
raw panel password, user session, or unrelated tenant data into this Worker.
Test the authenticated empty probe and a synthetic image via workers.dev before
installing the private BRAND_SERVICE binding on the editorial Worker. The
existing VPS path is retained only for an unbound local installation. Disable
the temporary workers.dev public endpoint after integration verification. No
DNS record or customer dashboard route needs to change.

The signed protocol accepts at most 8 MiB, checks the current 90-second time
window, validates the HMAC before reading the body, and checks the content
digest. It accepts bounded JPEG, static non-interlaced PNG (up to 8 bits per
channel) and non-animated WebP, with at most 4,194,304 decoded pixels and a
64px minimum edge. Oversize, malformed and unsupported images fail closed.
It downsizes to fit 2048px, removes EXIF/ancillary metadata in the JPEG output,
and applies the channel's existing semi-transparent handle graphic in the
bottom-right corner. No raw image is returned without the watermark.
The output ceiling is 4 MiB. A single renderer intentionally rejects a
concurrent render instead of increasing the peak memory footprint.

Rollback: restore the previous editorial Worker version if its previous VPS
renderer is available; otherwise retain the existing safe text fallback.
