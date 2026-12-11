#!/usr/bin/env node
'use strict';
/**
 * PreToolUse hook: lets only SELECT queries reach execute_gaql.
 *
 * Prints nothing when the query is fine, so Claude Code's normal permission
 * prompt still applies. Disable with GOOGLEADSAGENT_DISABLE_GAQL_VALIDATOR=1.
 */

function checkQuery(query) {
  const q = String(query || '').replace(/\s+/g, ' ').trim();
  if (!q) return 'The GAQL query is empty.';
  if (!/^SELECT\s/i.test(q)) return 'Only SELECT queries are allowed. Use the write tools for changes.';
  if (!/\sFROM\s+[a-z_]+/i.test(q)) return 'The GAQL query has no FROM clause.';
  if (q.length > 10000) return 'The GAQL query is longer than 10,000 characters.';
  return null;
}

function main() {
  if (process.env.GOOGLEADSAGENT_DISABLE_GAQL_VALIDATOR === '1') return;
  let input = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (chunk) => { input += chunk; });
  process.stdin.on('end', () => {
    let reason;
    try {
      reason = checkQuery(JSON.parse(input).tool_input?.query);
    } catch (_) {
      reason = 'The GAQL check could not read the tool call.';
    }
    if (!reason) return;
    process.stdout.write(JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason: reason,
      },
    }));
  });
}

if (require.main === module) main();
module.exports = { checkQuery };
