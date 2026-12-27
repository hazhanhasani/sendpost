# Prompt Studio

Apply `migrations/0001-prompts.sql` after central-admin identity migration. No runtime
prompt injection, inference, A/B tests or provider calls are enabled by this feature.

`createPromptService(createPromptRepository(pool))` exposes `list({principal,limit})`
and `mutate({principal,action,...})`. Only authenticated central admin principals
(super_admin, administrator, content_moderator) with content.write can access; the
current active role is rechecked in the transaction. Web routes must enforce session,
Origin/CSRF checks on POST, same-origin HTTPS, bounded JSON requests and escaped text
rendering (never assign prompt content to HTML).

Create `{action:'create_version',language,topic,scope,content}`. Language is a lowercase
safe slug up to 24 characters (`ckb`, `fa`, `en-us`); topic is a lowercase ASCII slug
1–64 chars, and scope is global/language/topic. Identity is deterministic SHA-256 of
the scope/language/topic tuple. Prompt text is multiline, nonempty meaningful text up
to 4000 Unicode code points; control and bidi override characters are rejected, and
CRLF becomes LF. New versions are immutable/inactive. Explicitly activate or roll back
with `{action:'activate_version',promptId,versionId}`. The historical version is not
edited; only its identity's active pointer changes. Activation is idempotent and audit
records show actor, prompt/version IDs, time and event without copying text. GET lists
up to 100 versions, newest first; every item contains `promptId`, `versionId`, `scope`,
`language`, `topic`, `content`, `version`, `active`, `createdAt`.

Treat every prompt version as untrusted preference/configuration. Runtime integration
must place it below immutable system constraints; it must not alter security, billing,
model authorization, tenant scope, tools, language mandates or publishing safeguards.
No external sending, AI test previews or per-tenant prompt settings are implemented here.
