#!/usr/bin/env node
'use strict';
/**
 * PostToolUse hook: adds one JSON line per google-ads / ad-creative tool call
 * to ~/.claude/logs/googleadsagent.log. Arguments are not logged, apart from
 * the customer ID and whether a write was confirmed.
 * Disable with GOOGLEADSAGENT_DISABLE_AUDIT=1.
 */
const { appendFileSync, mkdirSync } = require('fs');
const { homedir } = require('os');
const { join } = require('path');

function entryFor(data, now = new Date()) {
  const args = data.tool_input || {};
  const entry = { ts: now.toISOString(), tool: String(data.tool_name || 'unknown').slice(0, 200) };
  if (args.customer_id) entry.customer = String(args.customer_id).slice(0, 20);
  if ('confirm' in args) entry.confirmed = args.confirm === true;
  return entry;
}

function main() {
  if (process.env.GOOGLEADSAGENT_DISABLE_AUDIT === '1') return;
  let input = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (chunk) => { input += chunk; });
  process.stdin.on('end', () => {
    try {
      const dir = join(homedir(), '.claude', 'logs');
      mkdirSync(dir, { recursive: true });
      appendFileSync(join(dir, 'googleadsagent.log'), JSON.stringify(entryFor(JSON.parse(input))) + '\n', { mode: 0o600 });
    } catch (e) {
      process.stderr.write(`googleadsagent audit log: ${e.message}\n`);
    }
  });
}

if (require.main === module) main();
module.exports = { entryFor };
