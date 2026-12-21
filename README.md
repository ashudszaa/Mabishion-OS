# Mabishion AI Office

Private development prototype in Mabishion-OS. The planned website is mabishion.xo.je and the social handle is @mabishion. Neither is connected. See the [v0.2 development handoff](docs/Mabishion-AI-Office-Handoff-v0.2.docx).

## Local pilot

Use Node.js 24. From a checkout run `npm ci`, `npm run release`, then `npm start`. Alternatively extract the generated `dist/Mabishion-OS.zip` and run `node local.mjs` in its Mabishion-OS folder. The extracted edition needs no npm install. Read [local setup and recovery](START.md) before first use.

This loopback edition stores its own SQLite database outside the repository. It does not connect to the Wrangler development database. For an automated browser check of the fresh archive, install Python Playwright and Chromium and run `python3 tests/release.py`. The test uses a temporary profile and executes the generated sample in a fresh folder. See [verification evidence](docs/local-verification.md).

## Build and test

With Node 24, run `npm ci` then `npm test`. This builds the Worker and runs the tests using disposable keys and a temporary Miniflare D1 database. No development server or .dev.vars file is needed. Run `npm run build` alone to bundle the Worker into dist without deployment.

## Alternative development server with Wrangler

From this directory, create a local access key once. The exclusive write preserves an existing .dev.vars file.

```sh
npm ci
node -e "require('node:fs').writeFileSync('.dev.vars',['FOUNDER_TOKEN','QA_TOKEN'].map(k=>k+'='+require('node:crypto').randomBytes(32).toString('hex')).join('\n')+'\n',{flag:'wx',mode:0o600})"
npm run migrate
npm run dev -- --port 8794
```

Open http://127.0.0.1:8794 and use the value after FOUNDER_TOKEN= in your private .dev.vars file. Keep this key out of Git and chat. Choose a sample, confirm it is fictional and create a task. Reload to lock and sign back in to confirm persistence. Never expose the Wrangler development server.

## Run a fictional product through the pipeline

1. If upgrading a single-key installation, add a distinct random QA_TOKEN to .dev.vars and rerun the local migrations. Keep both keys private and use separate browsers for the two roles.
2. As founder, select Review on a task. Save acceptance notes for the fixed intake template. Approve that revision (G-02), then approve the local build (G-03). A new revision invalidates the previous approval path.
3. Lock the app. The reviewer uses QA_TOKEN, opens Review, downloads the ZIP and checks its SHA-256 against the displayed checksum. Inspect the files and run node run.mjs in an isolated unpacked directory with Node 24. Compare the output to expected.json, check the plan and record findings. The generated script demonstrates deduplication within one process. It is not a hosted service.
4. A failed review allows another attempt on the same run. Use a new revision for scope changes. Each attempt requires its own evidence. The founder can accept the active passing export (G-04). This does not deploy anything.

Test records include simulated approvals and QA reports. The shared development machine holds both keys. Real independent sign-off requires a separate reviewer with isolated credentials. The prototype stores immutable step history and ZIP bytes in local D1. A synchronous fixed-template builder does not interpret arbitrary plan text or call AI providers. Production identity, queued jobs, external agents, marketing, payments and deployment remain outside the prototype.

Hosting selection is [Workers Free](https://developers.cloudflare.com/workers/platform/pricing/) with [D1 Free](https://developers.cloudflare.com/d1/platform/pricing/). The database ID is a local placeholder. No remote resources are provisioned. Require separate approval, authentication hardening, tested backups and quota controls before any deployment.
