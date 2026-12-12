const { readFileSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const { buildReports, categorizeTransactions } = require('../demo/finance.cjs');
const transactions = require('../demo/transactions.json');

const artifactPath = join(__dirname, '../demo/personal-finance-demo.json');
const artifactName = 'demo/personal-finance-demo.json';

function nodeSource(fn, entryPoint) {
  return `${fn.toString().replace(/\r\n/g, '\n')}\n\n${entryPoint}`;
}

function codeNode(id, name, x, jsCode) {
  return {
    parameters: { mode: 'runOnceForAllItems', language: 'javaScript', jsCode },
    id,
    name,
    type: 'n8n-nodes-base.code',
    typeVersion: 2,
    position: [x, 0],
  };
}

function buildWorkflow() {
  // Validate the fixture and financial totals before generating an import.
  buildReports(categorizeTransactions(transactions));

  const nodes = [
    {
      parameters: {},
      id: '00c07ec8-eb23-4336-80be-17462ff48a03',
      name: 'Manual Trigger',
      type: 'n8n-nodes-base.manualTrigger',
      typeVersion: 1,
      position: [0, 0],
    },
    codeNode(
      'b08bfa41-7eb1-4717-96f0-13ceed247aef',
      'Load Synthetic Transactions',
      240,
      `const transactions = ${JSON.stringify(transactions, null, 2)};\n\nreturn [{ json: { transactions } }];`,
    ),
    codeNode(
      'cc232893-d60d-4732-9dd7-78deb9ad5e56',
      'Categorize Transactions',
      480,
      nodeSource(categorizeTransactions, [
        'const transactions = categorizeTransactions($input.first().json.transactions);',
        'return [{ json: { transactions } }];',
      ].join('\n')),
    ),
    codeNode(
      'a5602680-7454-484e-91de-b339bb76207f',
      'Generate Finance Reports',
      720,
      nodeSource(buildReports, 'return [{ json: buildReports($input.first().json.transactions) }];'),
    ),
  ];

  const connections = Object.fromEntries(nodes.slice(0, -1).map((current, index) => [
    current.name,
    { main: [[{ node: nodes[index + 1].name, type: 'main', index: 0 }]] },
  ]));

  return {
    name: 'Synthetic Personal Finance Demo',
    nodes,
    connections,
    settings: { executionOrder: 'v1', timezone: 'UTC' },
    active: false,
  };
}

function renderWorkflow() {
  return `${JSON.stringify(buildWorkflow(), null, 2)}\n`;
}

function main(args) {
  if (args.length > 1 || (args.length === 1 && args[0] !== '--check')) {
    console.error('Usage: node scripts/build-demo.cjs [--check]');
    process.exitCode = 1;
    return;
  }

  const expected = renderWorkflow();
  if (args[0] !== '--check') {
    writeFileSync(artifactPath, expected);
    console.log(`Generated ${artifactName}.`);
    return;
  }

  const actual = readFileSync(artifactPath, 'utf8').replace(/\r\n/g, '\n');
  if (actual !== expected) {
    console.error(`${artifactName} is out of date. Run node scripts/build-demo.cjs.`);
    process.exitCode = 1;
    return;
  }
  console.log(`${artifactName} matches its source.`);
}

if (require.main === module) {
  main(process.argv.slice(2));
}

module.exports = { renderWorkflow };
