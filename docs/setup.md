# Local setup and verification

## Run in n8n

Native n8n import and execution remain unverified. The values in this guide come from offline tests of the exported Code nodes.

Use a disposable local n8n instance. If you have Docker, this example starts the editor on a loopback port and discards the container when it stops. The initial image download requires internet access. [n8n Docker installation](https://docs.n8n.io/hosting/installation/docker/)

```sh
docker run --rm -it -p 127.0.0.1:5678:5678 -e N8N_DIAGNOSTICS_ENABLED=false -e N8N_VERSION_NOTIFICATIONS_ENABLED=false -e N8N_TEMPLATES_ENABLED=false n8nio/n8n
```

1. Open `localhost:5678` and complete the local instance setup if prompted.
2. Create a workflow. In the workflow menu, select **Import from File** and open [`demo/personal-finance-demo.json`](../demo/personal-finance-demo.json). [n8n workflow import guide](https://docs.n8n.io/workflows/export-import/)
3. Click **Execute Workflow**. In the last node, **Generate Finance Reports**, open the **JSON** output. Expect 13 categorized transactions, three weekly reports and two monthly reports, with `totals.savingsAllocationMinor` equal to `58321` and `totals.remainingAfterSavingsMinor` equal to `106866`.
4. If you started the disposable container, press Ctrl+C in its terminal when finished.

Only the demo export contains the executable code and fixture. The disabled graphs in [`workflows/`](../workflows/) can be opened as architecture references. The [example configuration](../config.example.json) is a legacy illustration associated with those graphs. The demo reads its embedded fixture.

## Verify or regenerate the demo

From the project root, run the following checks with Node.js 22 or later and Python 3.12 or later. The test runner executes the financial functions and the exported Code-node JavaScript locally, using a minimal shim for n8n's input API.

```sh
node scripts/build-demo.cjs --check
node --test
python scripts/sanitize.py audit
```

If the test runner reports `spawn EPERM` in a restricted environment, run `node --test --test-isolation=none` to execute the same tests in one process.

When editing the synthetic fixture or finance code, run `node scripts/build-demo.cjs` to regenerate the importable workflow. Then repeat the checks. The demo generator writes to `demo/`.

## Audit the sanitized architecture

The standard audit checks the retained graphs and their generated diagrams, the demo JSON and trigger configuration, the project inventory, and patterns for credentials and personal information. It reports finding categories without printing matched values.

With Gitleaks installed, run `gitleaks dir --redact=100 --no-banner .` to scan the working directory for secrets. Run `gitleaks git --staged --redact=100 --no-banner .` to scan staged changes before committing.

Owners of all five raw source exports can also run the read-only comparison below. Keep the inputs outside this project. The five paths are required together. This adds a comparison against the source topology and checks for retained source strings.

```text
python scripts/sanitize.py audit --backup <path> --manual <path> --statement <path> --api <path> --authorization <path>
```
