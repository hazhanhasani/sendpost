# Customer Telegram bot module

Independent from the existing editorial bot. Requires a separate BotFather token, a verified webhook (or authenticated polling service), and the SaaS persistence, billing and content adapters. No production bot token, real payment, or external publishing is configured by this directory.

## Entry point

`import { createCustomerBot } from './saas/bot/index.js';`

`const bot = createCustomerBot({ store, telegram, billing, content });`

`await bot.handleUpdate(update);`

Use the **customer bot's own token** for every Telegram call. The HTTP/webhook adapter must verify the configured secret token before invoking the handler. Polling mode must advance the offset only after durable processing. Do not mix the existing editorial bot's update IDs or credentials.

The wizard carries a monotonic revision in each callback, checks private chat identity, and reserves a CAS revision before side effects. On crash the UI is resumable using /start; busy state expires after two minutes. Ambiguous side effects are not blindly retried. Provide a persistent unique namespace for update IDs, not an in-memory Set in production.

## Adapters

### `store`
- `claimUpdate(updateId:string): Promise<boolean>`: atomic insert-if-absent, namespaced to customer bot. Claims must survive restart. Payment adapter additionally deduplicates unique charge IDs.
- `getSession(userId:string): Promise<Session|null>`: session keyed only by authenticated Telegram user ID; may exist before customer creation.
- `saveSession(userId:string,session,expectedRevision:number): Promise<boolean>`: atomic compare-and-swap. Absent session is revision 0. Store exactly incoming revision including busy timestamp. Never accept arbitrary customer IDs from an update.
- `upsertCustomer({userId,locale}): Promise<unknown>`: idempotent account creation/update after explicit registration or locale change; no personal phone/name data required.
- `listChannels(userId): Promise<Array<{title,telegramChatId}>>`: only channels the customer manages, via verified membership. Telegram IDs are canonical decimal strings, not internal UUIDs.
- `getAccount(userId): Promise<string|{displayName:string}>`
- `listPlans(userId): Promise<Array<{id:string,name:string,priceStars:integer,durationDays:positiveInteger}>>`: active and authorized immutable plan-version IDs. Do not use display name to resolve prices.
- `activateChannel({userId,channelId,profile,planId}): Promise<boolean>`: transactionally check tenant binding, current active entitlement, channel cap, profile features and publication mode, register/update only this tenant's channel in **draft-only** mode. Return strict true only when committed. Duplicate activation must be harmless.
- optional `schedulePage(userId,offset)`, `scheduleReview(userId,choice)`, `cancelSchedule(userId,choice)`: the public bot uses eight-item pages from the tenant-scoped queued-text calendar (first 104 eligible jobs), then reloads the exact job/post/channel for a separate cancellation preview. Confirmation is revision-fenced and calls the same queue cancellation transaction as the web UI. The public-bot update journal, cancellation, audit event, session and reply outbox are committed in the existing outer transaction. No channel send or paid inference is involved. A cancellation can still stop a queued send after subscription expiry or publication suspension.
- optional `supportPage(userId,offset)`, `supportThread(userId,ticketId,page)`, `replyTicket(userId,ticketId,text)`: paginate the tenant's newest tickets (up to the repository's 200-ticket cap), review full messages in bounded Unicode-safe pages, and reply only after an explicit preview confirmation. The thread and state are rechecked with current membership; closed tickets are read-only. The support message, audit, update journal, session and reply outbox commit in the same bot transaction. No channel posts or external provider calls are made.
- optional `getSection({userId,section}): Promise<string>`: tenant-scoped summaries/help for reports, AI/content settings, sources, schedule, drafts, wallet, referral, support, terms, paymentSupport. Return trustworthy text only (no parse_mode). Terms and payment support should be configured before opening paid checkout.

Profile fields: `topic,language,style,types[],sources:[{reference,reviewRequired:true}],mode:'draft',channelId,channelRef,channelTitle`. Source entries are **unreviewed references**, not fetch permissions; never retrieve them without authorization and SSRF controls. The customer may return and edit the settings before purchase. The billing/activation layer enforces plan features and caps; menu choices cannot bypass them.

### `telegram.call(method,payload)`
Returns the Telegram API **result** (not the JSON envelope), or throws on a transport/API error. Methods used: getMe, getChat, getChatMember, sendMessage, editMessageText, answerCallbackQuery, sendInvoice, answerPreCheckoutQuery. All actions addressed to authenticated private chat or verified channel lookup; no channel posting here.

The first channel can be public via @username or t.me/username, or private via numeric ID or a forwarded channel post. The live membership check requires customer creator/admin and bot administrator with posting permission; repeated before checkout and activation.

### `billing`
- `startCheckout({userId,planId,channelId,requestId}): Promise<Invoice|null>`: re-resolve immutable plan and amount from server, idempotent per requestId. Return null while disabled. Invoice: title ≤32 characters, description ≤255, opaque payload 1–128 bytes, currency XTR, empty provider_token, one price with positive safe integer amount; optional subscription_period 2592000 for Telegram Stars recurring subscription as supported by backend. Only trusted backend data become invoice fields; chat ID is forced by handler.
- `isEntitled({userId,planId,channelId}): Promise<boolean>`: check current active entitlement, plan binding, channel and tenant. True is necessary for preview/activation but not sufficient for activation transaction.
- `preCheckout(query): Promise<boolean>`: validate user, payload, currency and exact amount against server order, before Telegram's response deadline; false rejects. This method must be quick (Telegram requires answer within 10 seconds).
- `successfulPayment({userId,payment}): Promise<boolean>`: verify and record using exact provider charge ID and amount/payload, deduplicate transactionally; true only if recorded or already recorded. A payment alone never activates publication.
- Buy/renew menus support an existing, verified channel and select a current plan. A new customer must add a channel first. Store and billing enforce entitlement policy for upgrades, refunds, and renewals.

### `content.preview({userId,channelId,planId,requestId,profile}): Promise<string|{text:string}>`
Private preview only, after active entitlement and fresh channel rights. Must reserve quota/budget transactionally, apply moderation and review, and deduplicate requests. No posting or cost until server-side validation.

## Checks

`node --test saas/tests/bot.test.js`

Tests cover private-only onboarding, resume/back, update idempotency, cross-chat/stale callbacks, role and posting rights, checkout payload, subscription revalidation, private previews, draft-only activation, concurrent callback handling, invalid invoice rejection, existing-channel renewal, and payment support routing. Tests use synthetic adapter data and no real Telegram or payment API.

## Official Telegram references

- [Bot API](https://core.telegram.org/bots/api#getchatmember)
- [Stars payment API](https://core.telegram.org/bots/payments-stars)

## Remaining integration

The independent customer bot uses the authenticated public webhook and durable PostgreSQL adapters on the SendPost server. Customer registration and the draft-only workspace are available independently of commercial admission. Actual paid checkout, AI inference, and public publishing remain subject to separately verified provider, billing, budget, entitlement and owner controls. This module's automated fixtures do not perform a real Telegram purchase or publish to a real channel.

## Customer bot connection reliability
The active dedicated bot binding is checked every three minutes. The idempotent getMe and getWebhookInfo health reads may each retry once after a 250 ms delay on network/5xx failure, but never on authoritative 4xx or 429 responses. No write operation (including setWebhook, sendMessage, or invoice delivery) gains an automatic retry. After both transient reads fail, admission still fails closed and the next health check runs after 30 seconds; confirmed Telegram rate-limit delays are respected. Mismatching webhook/identity, explicit suspension, and token rotation do not bypass admission. Shutdown cancels future loops and waits for in-flight private outbox/verification work.
