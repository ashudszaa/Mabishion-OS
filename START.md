# Mabishion AI Office • Local release

1. Install Node.js 24. Extract the entire ZIP into a new folder.
2. In the folder containing local.mjs run `node local.mjs`. No npm install, cloud login or API keys are needed. Open the address printed in the terminal on the same computer. Stop with Ctrl+C.
3. Open the access.json file at the path printed in the terminal. Copy the FOUNDER_TOKEN value without quotes into the password field. Keep the file private. Never send either key in chat.
4. Choose a fictional brief and priority, confirm, then create a task. Select Review, save a revision, approve the plan and approve the build. Only the fixed sample automation is generated. Notes are acceptance criteria, not executable instructions.
5. Lock the workspace. A reviewer with the QA_TOKEN can download the exact ZIP. Check its digest, inspect the files and run `node run.mjs` in a fresh unpacked folder. Compare output with expected.json. Record observations and a verdict. A failed attempt can be retried. Changed scope requires a new revision.
6. Sign back in as founder. Review the QA report, accept the passing export and download the decision history separately.

## Recovery

Data lives in .mabishion-office inside your home directory, separate from Wrangler development data. Set MABISHION_DATA to choose another directory or PORT to change the port. Run `node local.mjs backup` with the same data directory to produce a SQLite snapshot. Keep a private copy off the device. To restore, stop the server, copy the snapshot as office.sqlite into a new empty data directory and start with MABISHION_DATA pointing there. New keys are created. Check tasks and downloads before retiring the previous directory.

This local pilot uses fictional data only. Anyone with access to your OS profile can read the database and both keys. Do not expose it to a network. Role simulation on one machine does not constitute independent release certification. No AI, payment, publishing or deployment services are connected.
