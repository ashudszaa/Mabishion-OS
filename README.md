# Mabishion AI Office

A browser-only workspace for a private, cloud-hosted intake and review workflow. [Development handoff v0.3](docs/Mabishion-AI-Office-Handoff-v0.3.docx). The planned website is mabishion.xo.je. A live workspace URL is pending cloud provisioning and release approval.

## Browser workflow

1. The founder selects a fictional brief, creates a task, reviews its acceptance notes and approves the plan and build separately.
2. The reviewer selects **Run verification**. The Worker retrieves the exact stored artifact, verifies its checksum, reads its supported workflow definition, processes the fixture twice in fresh state and compares the resulting task to the expected output.
3. The reviewer checks the result and records a separate verdict. The founder can accept only the current passing export. Exporting a copy or the decision history is optional.

The pilot supports a fixed intake template. It does not execute arbitrary code from exports. Older exports without a workflow definition need a fresh revision and approval. No autonomous generation, publishing, scheduled jobs or payments are live.

## Engineering checks

Use Node 24 in the build environment. Run `npm ci` and `npm test` to bundle the Worker and test disposable D1 data. With Python Playwright and Chromium available, run `python3 tests/release.py` to check the browser flow against an isolated Workers simulator. These commands are for testing only. No setup is required on the founder's device.

## Deployment boundary

The target is [Cloudflare Workers Free](https://developers.cloudflare.com/workers/platform/pricing/) and [D1 Free](https://developers.cloudflare.com/d1/platform/pricing/). The database ID in wrangler.jsonc is a placeholder. No remote resources have been provisioned by this build.

Before staging, obtain G-05 for the account and G-09 for the deployment. Bind a dedicated D1 database as DB, apply the migrations to that database, set distinct FOUNDER_TOKEN and QA_TOKEN secrets through the host, and configure a private HTTPS route with identity protection. Never expose development credentials. The current bearer keys are pilot credentials only. Require production identity and recovery controls before real data.

Verify the hosted workflow with two isolated roles, backup and restore, quota handling and an independent report before sign-off. Test scheduled jobs separately with browsers closed when that phase is implemented.
