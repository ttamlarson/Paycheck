# Paycheck

Paycheck is a pay-period budgeting PWA. The frontend works locally with encrypted, on-device storage; the optional Cloudflare Worker adds bank sync and AI budget Q&A.

## Australian bank connection

The Worker is configured for Australia by default (`PLAID_COUNTRIES=AU`). This does not guarantee every Australian bank or account type is supported. Confirm your institution is available in the chosen aggregator before relying on bank sync. If it is not, use a supported Australian provider such as Basiq or Akahu through a separately implemented adapter; do not enter bank credentials into Paycheck itself.

## Deploy the backend

1. Create a Cloudflare KV namespace and replace `PASTE_KV_ID_HERE` in `wrangler.toml` with its ID.
2. Install Wrangler and authenticate: `npm i -g wrangler && wrangler login`.
3. Add secrets: `wrangler secret put PLAID_CLIENT_ID`, `wrangler secret put PLAID_SECRET`, `wrangler secret put APP_TOKEN`, and `wrangler secret put ANTHROPIC_API_KEY`.
4. Keep `PLAID_ENV=sandbox` until the integration is fully tested. Configure the production environment only after the aggregator grants approval.
5. Deploy with `wrangler deploy`.
6. In Paycheck, open **Backend settings**, enter the Worker URL and the same private `APP_TOKEN`, then save.
7. Open `https://YOUR-WORKER-URL/link?key=YOUR_APP_TOKEN` to link an institution. Treat this URL as sensitive and clear it from browser history afterwards.

The Worker keeps provider secrets server-side. The shared `APP_TOKEN` grants access to transaction data, so use a long random value, do not share it, and rotate it if exposed.

## Current limitations

- Bank sync is user-triggered and retrieves transactions from the selected start date.
- Production access, supported institutions, account permissions and provider fees depend on the aggregator.
- AI Q&A requires an Anthropic API key.
- Frontend budget data remains encrypted in this browser; bank transactions are imported into that local budget and are not automatically backed up to another device.
