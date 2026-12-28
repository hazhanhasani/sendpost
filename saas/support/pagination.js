// The support repository permits at most 200 tickets per tenant. Every ticket
// remains reachable in the compact Telegram list without an unbounded query.
export const supportPageSize=8,supportMaxOffset=192;
export const validSupportOffset=n=>Number.isSafeInteger(n)&&n>=0&&n<=supportMaxOffset&&n%supportPageSize===0;
