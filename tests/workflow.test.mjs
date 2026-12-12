import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Script } from 'node:vm';

import finance from '../demo/finance.cjs';
import generator from '../scripts/build-demo.cjs';

const artifact = readFileSync(new URL('../demo/personal-finance-demo.json', import.meta.url), 'utf8');
const workflow = JSON.parse(artifact);
const transactions = JSON.parse(readFileSync(new URL('../demo/transactions.json', import.meta.url), 'utf8'));
const workflowPath = [
  'Manual Trigger',
  'Load Synthetic Transactions',
  'Categorize Transactions',
  'Generate Finance Reports',
];

function executeCodeNode(node, items) {
  const input = { first: () => items[0] };
  const script = new Script(`(function ($input) {\n${node.parameters.jsCode}\n})(input)`, {
    filename: node.name,
  });
  const output = script.runInNewContext({ input }, { timeout: 1000 });
  assert.ok(Array.isArray(output));
  assert.equal(output.length, 1);
  assert.ok(output[0].json && typeof output[0].json === 'object');
  return JSON.parse(JSON.stringify(output));
}

test('the checked-in n8n workflow matches the generator', () => {
  assert.equal(artifact.replace(/\r\n/g, '\n'), generator.renderWorkflow());
});

test('the import artifact is inactive and wires a manual run through its three Code nodes', () => {
  assert.equal(workflow.active, false);
  assert.deepEqual(workflow.nodes.map(({ name }) => name).sort(), [...workflowPath].sort());
  const ids = workflow.nodes.map(({ id }) => id);
  assert.ok(ids.every((id) => typeof id === 'string' && id.length > 0));
  assert.equal(new Set(ids).size, workflowPath.length);
  assert.deepEqual(Object.keys(workflow.connections).sort(), workflowPath.slice(0, -1).sort());

  for (const [index, name] of workflowPath.entries()) {
    const node = workflow.nodes.find((candidate) => candidate.name === name);
    assert.equal(node.credentials, undefined);
    assert.ok(!node.disabled);
    if (index === 0) {
      assert.equal(node.type, 'n8n-nodes-base.manualTrigger');
    } else {
      assert.equal(node.type, 'n8n-nodes-base.code');
      assert.equal(node.parameters.mode ?? 'runOnceForAllItems', 'runOnceForAllItems');
      assert.equal(node.parameters.language ?? 'javaScript', 'javaScript');
    }
    const next = workflowPath[index + 1];
    if (next) {
      assert.deepEqual(workflow.connections[name], { main: [[{ node: next, type: 'main', index: 0 }]] });
    }
  }
});

test('the exact workflow Code nodes emit the expected reports from the embedded fixture', () => {
  const [load, categorize, generate] = workflowPath.slice(1).map((name) => (
    workflow.nodes.find((node) => node.name === name)
  ));
  const loaded = executeCodeNode(load, [{ json: {} }]);
  assert.deepEqual(loaded, [{ json: { transactions } }]);

  const categorized = executeCodeNode(categorize, loaded);
  const expectedTransactions = finance.categorizeTransactions(transactions);
  assert.deepEqual(categorized, [{ json: { transactions: expectedTransactions } }]);

  const [{ json: report }] = executeCodeNode(generate, categorized);
  assert.deepEqual(report, finance.buildReports(expectedTransactions));
  assert.equal(report.currency, 'USD');
  assert.equal(report.savingsRatePercent, 20);
  assert.equal(report.totals.transactionCount, 13);
  assert.equal(report.totals.incomeMinor, 291605);
  assert.equal(report.totals.expenseMinor, 126418);
  assert.equal(report.totals.netMinor, 165187);
  assert.equal(report.totals.savingsAllocationMinor, 58321);
  assert.equal(report.totals.remainingAfterSavingsMinor, 106866);
  assert.deepEqual(report.weeklyReports.map(({ weekStarting, netMinor, savingsAllocationMinor }) => [
    weekStarting, netMinor, savingsAllocationMinor,
  ]), [['2026-01-26', 142587, 50000], ['2026-02-02', 29635, 8321], ['2026-02-09', -7035, 0]]);
  assert.deepEqual(report.monthlyReports.map(({ month, netMinor, savingsAllocationMinor }) => [
    month, netMinor, savingsAllocationMinor,
  ]), [['2026-01', 145607, 50000], ['2026-02', 19580, 8321]]);
});
