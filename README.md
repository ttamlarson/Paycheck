# Paycheck

Paycheck is a pay-period budgeting PWA. Budget data is encrypted in the user's browser. The optional Cloudflare Worker provides Australian Open Banking sync and AI budget Q&A.

## Bankwest Open Banking (CDR)

Paycheck uses Basiq's Australian API and hosted consent journey. Bankwest is selected by the user inside the Basiq consent interface; eligible account access depends on Bankwest's account rules and the user's consent. Bankwest's CDR flow redirects the customer to Bankwest to authenticate and choose accounts. Paycheck never collects a Bankwest PAN or password.

### Configure Basiq

1. Register a Paycheck application in the [Basiq Developer Dashboard](https://dashboard.basiq.io/).
2. Create an API key for the application and keep it private.
3. Complete Basiq's application activation and production onboarding before expecting real Bankwest data. Sandbox credentials do not connect to a real Bankwest account.
4. Configure the Worker secret: `npx wrangler secret put BASIQ_API_KEY`.
5. Configure `APP_TOKEN` and, if using the assistant, `ANTHROPIC_API_KEY`.
6. Deploy the Worker with `npx wrangler deploy`.
7. In Paycheck, open **Backend settings**, enter the deployed Worker URL and the same private `APP_TOKEN`.
8. Select **Connect Bankwest**, enter your name, email and Australian mobile, then continue to the Basiq consent screen. Select Bankwest and approve only the accounts/data you want to share.
9. Return to Paycheck and select **Sync bank**. The Worker retrieves accounts and posted transactions from Basiq.

Basiq's API key is a privileged server credential. Never put it in GitHub, browser JavaScript, a PWA setting, or a public issue. It must remain a Cloudflare Worker secret. The app's `APP_TOKEN` is also sensitive.

### Test mode and live access

Basiq provides a sandbox for development, including simulated Open Banking consent, but its sandbox institution is not Bankwest. Real Bankwest connections require Basiq to activate the application for live data and complete any required security/compliance steps. The integration is not production-ready until a real Bankwest consent and transaction sync has been successfully tested.

### Privacy and security notes

- Bankwest data is read-only through CDR; this integration does not initiate transfers or payments.
- Bankwest says customers can stop sharing at any time through Bankwest App/online banking under Profile → Settings → Security and privacy → Data sharing.
- The current Paycheck backend uses a single Basiq user record in KV for this private, single-user integration. Before public multi-user release, this must be replaced with per-account authentication and isolated Basiq user IDs; do not deploy this shared-token design as a public multi-user finance service.
- Transaction data is retrieved on demand and imported into Paycheck's encrypted local budget store. Cross-device sync is not provided by this backend.
- Bankwest account eligibility and transaction history depend on the accounts available for CDR sharing and the consent granted.

## Other features

- CSV/PDF import is performed in the browser.
- AI Q&A requires an Anthropic API key and uses the budget summary supplied by the browser.
- The budget remains available without a bank connection.
