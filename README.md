# Mabishion AI Office

Private development prototype in Mabishion-OS. The planned website is mabishion.xo.je and the social handle is @mabishion. Neither is connected. See the [v0.2 development handoff](docs/Mabishion-AI-Office-Handoff-v0.2.docx).

## Run locally with Node 24

From this directory, create a local access key once. The exclusive write preserves an existing .dev.vars file.

```sh
npm ci
node -e "require('node:fs').writeFileSync('.dev.vars','FOUNDER_TOKEN='+require('node:crypto').randomBytes(32).toString('hex')+'\\n',{flag:'wx',mode:0o600})"
npm run migrate
npm run dev -- --port 8794
```

Open http://127.0.0.1:8794 and use the value after FOUNDER_TOKEN= in your private .dev.vars file. Keep this key out of Git and chat. Choose a sample, confirm it is fictional and create a task. Reload to lock and sign back in to confirm persistence. Run `npm test` in another terminal while the local server is running. Tests write synthetic records to local D1. Never expose the Wrangler development server.

## Scope

The API supports fixtures, intake submission, paginated task list, task details and audit history. The server accepts only supplied fictional examples. Matching keys replay the original task, conflicting valid payloads return 409. A new form submission starts a new request. The prototype uses a local bearer key in memory. It does not implement production founder sessions, independent service identities, approvals, product builds, QA sign-off or deployment.

Hosting selection is [Workers Free](https://developers.cloudflare.com/workers/platform/pricing/) with [D1 Free](https://developers.cloudflare.com/d1/platform/pricing/). The database ID is a local placeholder. No remote resources are provisioned. Require separate approval, authentication hardening, tested backups and quota controls before any deployment.
