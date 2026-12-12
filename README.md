# Personal Finance Automation with n8n

This project demonstrates how to turn a transaction ledger into reproducible cash-flow reports. The n8n demo export categorizes 13 synthetic USD transactions, reports income and expenses by week and month, and calculates a 20% savings allocation on each inflow. It uses deterministic rules and integer cents so every reported amount can be traced back to the fixture.

## Run the demo

Native n8n import and execution remain unverified. Automated tests run the exported Code nodes in Node.js. The steps below describe how to try the workflow in n8n.

1. In a disposable local n8n editor, create a workflow and choose **Import from File** in the workflow menu.
2. Select [personal-finance-demo.json](demo/personal-finance-demo.json) and click **Execute Workflow**.
3. Open **Generate Finance Reports** and select its **JSON** output to see categorized transactions, overall totals, three weekly reports, and two monthly reports.

The demo embeds its input and calculations. It requires no bank credentials, paid APIs, or database configuration. See the [local setup guide](docs/setup.md) for a disposable editor and the offline checks.

| Expected result for the bundled fixture | USD |
| --- | ---: |
| Income | $2,916.05 |
| Expenses | $1,264.18 |
| Net cash flow | $1,651.87 |
| Savings allocation | $583.21 |
| Remaining after allocation | $1,068.66 |

The fixture runs from 26 January to 10 February 2026. Its first reporting week crosses a month boundary, so the weekly and monthly reports show two views of the same ledger. Savings are a budgeting calculation with no transfer of funds. The [architecture](docs/architecture.md) covers the rounding, calendar, and categorization rules.

## Repository map

| Path | Purpose |
| --- | --- |
| [`demo/`](demo/) | Importable workflow, synthetic dataset, and JavaScript calculation source |
| [`workflows/`](workflows/) | Five original sanitized exports that preserve the architecture of the source project |
| [`tests/`](tests/) | Financial assertions and a harness that executes the Code nodes from the demo export |
| [`scripts/`](scripts/) | Deterministic demo generation and the offline security audit |
| [Changelog](CHANGELOG.md) | Release contents and verification status |

The five sanitized exports document statement synchronization, manual entry and reporting, an authorization callback, backup, and an experimental bank API flow. Each export is inactive, with disabled nodes and empty parameters. The [sanitized workflow diagrams](docs/sanitized-architecture.md) document their retained routing.

## Verify locally

Run these commands from the project root with Node.js 22 or later and Python 3.12 or later. No project packages need to be installed.

```sh
node scripts/build-demo.cjs --check
node --test
python scripts/sanitize.py audit
```

The Node tests cover the calculations and run the exact JavaScript embedded in the demo export with a minimal n8n input shim. The Python audit checks strict JSON, the sanitized graphs, the demo export structure, the project file inventory, and recognizable sensitive patterns. [GitHub Actions](.github/workflows/ci.yml) runs these checks and adds Gitleaks secret scanning.
