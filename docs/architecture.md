# Workflow architecture

The portfolio contains a synthetic demo of the financial pipeline and five sanitized exports that document the source project's topology with disabled nodes and empty parameters. Offline tests execute the demo's exported Code nodes. Native n8n import and execution remain unverified.

## Synthetic finance demo

~~~mermaid
flowchart LR
    A["Manual Trigger"] --> B["Load Synthetic Transactions"]
    B --> C["Categorize Transactions"]
    C --> D["Generate Finance Reports"]
~~~

The trigger starts a single batch. The fixture node loads the embedded data, the categorization node validates and classifies each row, and the report node returns one JSON item. Its `transactions` array contains the classified ledger. `totals`, `weeklyReports`, and `monthlyReports` summarize the ledger at three reporting levels. Each total includes income, expenses, net cash flow, savings allocation, remaining cash, and income and expenses broken down by category.

### Data and calculation rules

| Concern | Demo behavior |
| --- | --- |
| Input | Each transaction has a unique ID, a booking date in `YYYY-MM-DD` form, a positive integer `amountMinor`, a direction of `inflow` or `outflow`, a `USD` currency code, and a description. Invalid rows and duplicate IDs stop the batch. |
| Categorization | Normalize case and diacritics, then apply ordered, direction-specific whole-word rules. The first matching rule supplies the category and appears in `matchedRule`. Rows with no match go to `other-income` or `other-expense`. |
| Cash flow | Sum inflows and outflows separately in cents. Net cash flow is income minus expenses. |
| Reporting periods | Group booking dates by Monday-start weeks or calendar months using UTC. Each view contains the periods represented in the fixture. A week can span two months. |
| Savings | Allocate one fifth of each inflow, rounded to the nearest cent, and aggregate the resulting allocations. Rounding at the transaction level lets the allocations reconcile across weeks, months, and the full ledger. Remaining cash equals net cash flow minus the allocation and can be negative. |

The report node processes each classified transaction once, updating the overall, weekly, and monthly aggregates together. It sorts period keys for chronological output. The 1 February grocery purchase illustrates the boundary rule. Its expense contributes to the week starting 26 January and to the February monthly report.

The rule-based classifier is explainable and repeatable. Its accuracy depends on the vocabulary covered by the rules. The demo is a single-currency, in-memory batch calculation. It has no scheduled trigger, persistent ledger, network requests, or fund transfers. Re-running the same fixture returns the same report.

[`demo/finance.cjs`](../demo/finance.cjs) contains the calculations and [`demo/transactions.json`](../demo/transactions.json) contains the fixture. [`scripts/build-demo.cjs`](../scripts/build-demo.cjs) embeds both in the [importable n8n workflow](../demo/personal-finance-demo.json). The automated tests also exercise the embedded Code nodes to check that the standalone export produces the expected report.

## Original sanitized architecture

| Export | Retained design |
| --- | --- |
| [Statement sync](../workflows/statement-sync.json) | Manual and scheduled entry points, statement retrieval, transaction normalization, duplicate checks, categorization, storage, and notification routes |
| [Cash and manual entries](../workflows/cash-and-manual.json) | Chat event routing, entry normalization and storage, callback-driven updates, and scheduled or on-demand report requests |
| [Authorization callback](../workflows/authorization-callback.json) | Webhook responses, authorization-state checks and writes, and token-handling routes |
| [Backup](../workflows/backup.json) | Manual and scheduled triggers, snapshot generation and storage, and notification |
| [Bank API prototype](../workflows/bank-api-prototype.json) | Experimental request, token-handling, transformation, and storage paths |

The sanitizer preserves retained node types, versions, and connection slots. It rebuilds labels, IDs, and layout from the reviewed specification and drops parameters and execution data. The [generated workflow diagrams](sanitized-architecture.md) show each retained branch, including detached nodes and routes. The [setup guide](setup.md) describes the static audit and optional source comparison.
