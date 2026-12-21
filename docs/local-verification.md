# Mabishion-OS local pilot verification

Target: Node 24 on Linux, local SQLite release and Miniflare D1 development tests. Only synthetic inputs were used. No deployment, external accounts, paid integrations or real business records were involved.

Tested archive SHA-256
```
1c824aa4caddbdbc1e5ace97b47872fbbf810721e109b1f7bdd307b96b487be9
```

| Check | Observed outcome |
| --- | --- |
| Clean dependency installation and Worker bundle | Passed |
| Automated integration tests | 6 passed, 0 failed, 0 skipped |
| Role checks and invalid input | Unauthorized requests and invalid fixture data rejected |
| Concurrent requests and approval replay | One task, one logical build, repeat request returned the saved result |
| Failed review | Retry retained the logical run. Evidence for a previous export was rejected |
| Superseded QA pass | Acceptance blocked after a newer failure |
| Audit and artifact immutability | Update and delete attempts rejected |
| Chromium, 1280 px and 390 px | Founder created a task, approved the plan and built an export. After restart the QA session downloaded and verified the ZIP |
| Export execution | Ran the downloaded script with Node in a clean directory. JSON matched expected output and contained one open task |
| Decision trail | Recorded the automated QA result and simulated founder acceptance. Downloaded history matched the five expected actions |
| Recovery | SQLite snapshot restored into a clean profile with new keys. Accepted status and artifact bytes matched |

Reproduce with Node 24, Python with Playwright and Chromium installed. Run `npm ci`, `npm run release` and `python3 tests/release.py` in order. Rebuilt ZIP digests may vary with tooling. Compare the digest above to the distributed archive.

The tests simulate both roles. They do not establish an independent human review, a live deployment, cross-platform certification or readiness for real customer data. The exported automation processes a fixed fixture. No general AI generation or external publication was tested.
