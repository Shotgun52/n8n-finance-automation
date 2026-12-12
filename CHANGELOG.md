# Changelog

## 1.0.0

- Added a standalone n8n demo export with 13 synthetic USD transactions, deterministic categorization, income and expense totals, and weekly and monthly reports.
- Added a 20% savings allocation on each inflow with rounding to the nearest cent and a remaining-cash calculation.
- Included five disabled, sanitized exports as architecture references and documented the demo's data model and reporting rules.
- Added financial tests, an offline harness for the exported Code nodes, a reproducible workflow generator, and GitHub Actions checks for tests, JSON validation, and secret scanning.

Verification covers the exported JavaScript in Node.js. Native n8n import and execution remain unverified.
