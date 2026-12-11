'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { mkdtempSync, writeFileSync, readFileSync, readdirSync, existsSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join, dirname, resolve } = require('node:path');

const ROOT = join(__dirname, '..');
const { findAnomalies, createWatcher, loadCredentials } = require('../monitors/anomaly-watch.js');
const TOOL = 'mcp__plugin_googleadsagent_google-ads__execute_gaql';

const runHook = (file, input, env = {}) =>
  spawnSync(process.execPath, [join(ROOT, 'hooks', file)], {
    input: JSON.stringify(input), encoding: 'utf8', env: { ...process.env, ...env },
  });

test('GAQL hook denies writes and stays silent on SELECT', () => {
  const call = (query) => runHook('validate-gaql.js', { tool_name: TOOL, tool_input: { query } }).stdout;
  const out = JSON.parse(call('UPDATE campaign SET status = PAUSED')).hookSpecificOutput;
  assert.equal(out.hookEventName, 'PreToolUse');
  assert.equal(out.permissionDecision, 'deny');
  assert.equal(call("SELECT campaign.id FROM campaign WHERE campaign.name LIKE '%update%'"), '');
  assert.match(call('SELECT campaign.id'), /FROM/);
});

test('hook matchers fit the names Claude Code gives plugin tools', () => {
  const { hooks } = JSON.parse(readFileSync(join(ROOT, 'hooks/hooks.json'), 'utf8'));
  const matches = (event, name) => new RegExp(`^(?:${hooks[event][0].matcher})$`).test(name);
  assert.ok(matches('PreToolUse', TOOL));
  assert.ok(matches('PostToolUse', TOOL));
  assert.ok(matches('PostToolUse', 'mcp__plugin_googleadsagent_ad-creative__validate_asset'));
  assert.ok(!matches('PostToolUse', 'Bash'));
});

test('audit log records the call but not its arguments', () => {
  const home = mkdtempSync(join(tmpdir(), 'gaa-'));
  const r = runHook('log-tool-call.js',
    { tool_name: TOOL, tool_input: { customer_id: '123', query: 'SELECT secret FROM x', confirm: true } },
    { HOME: home, USERPROFILE: home });
  assert.equal(r.stdout, '');
  const line = JSON.parse(readFileSync(join(home, '.claude/logs/googleadsagent.log'), 'utf8'));
  assert.deepEqual({ ...line, ts: 0 }, { ts: 0, tool: TOOL, customer: '123', confirmed: true });
});

const row = (date, metrics, name = 'Brand') => ({
  customer: { currencyCode: 'USD' }, campaign: { id: name, name }, segments: { date }, metrics,
});

test('anomaly rules', () => {
  const rows = [
    row('2026-01-01', { costMicros: '700000000', conversions: 70, clicks: '500', impressions: '10000' }),
    row('2026-01-08', { costMicros: '100000000', conversions: 5, clicks: '20', impressions: '1000', searchBudgetLostImpressionShare: 0.85 }),
    row('2026-01-08', { costMicros: '60000000', conversions: 0, clicks: '1', impressions: '10' }, 'Waste'),
    row('2026-01-08', { costMicros: '10000000', conversions: 0, clicks: '1', impressions: '10' }, 'Small'),
  ];
  assert.deepEqual(findAnomalies(rows, '2026-01-08').map((a) => a.key), ['cpa:Brand', 'ctr:Brand', 'budget:Brand', 'zero:Waste']);
  assert.match(findAnomalies(rows, '2026-01-08')[0].text, /20\.00 USD yesterday, up 100%/);
});

test('watcher signs in, queries and reports API errors', async () => {
  const creds = { developerToken: 'd', clientId: 'c', clientSecret: 's', refreshToken: 'r', loginCustomerId: '9', customerId: '1' };
  const calls = [];
  const ok = (body) => ({ ok: true, status: 200, json: async () => body });
  const fetchFn = async (url, init) => {
    calls.push({ url, init });
    if (url.includes('oauth2')) return ok({ access_token: 'a', expires_in: 3600 });
    return ok(init.body.includes('FROM ad_group_ad')
      ? [{ results: [{ campaign: { name: 'B' }, adGroup: { name: 'G' }, adGroupAd: { ad: { id: '7' } } }] }]
      : [{ results: [row('2026-01-08', { costMicros: '60000000' })] }]);
  };
  const { day, found } = await createWatcher({ creds, fetchFn })(new Date(2026, 0, 9));
  assert.equal(day, '2026-01-08');
  assert.deepEqual(found.map((f) => f.key), ['zero:Brand', 'ad:7']);
  assert.equal(calls.length, 3);
  assert.equal(calls[1].init.headers['login-customer-id'], '9');

  const failing = async (url) => (url.includes('oauth2')
    ? ok({ access_token: 'a', expires_in: 3600 })
    : { ok: false, status: 403, json: async () => [{ error: { message: 'Permission denied' } }] });
  await assert.rejects(createWatcher({ creds, fetchFn: failing })(), /Permission denied/);
});

test('credentials come from the environment, then google-ads.yaml', () => {
  const home = mkdtempSync(join(tmpdir(), 'gaa-'));
  writeFileSync(join(home, 'google-ads.yaml'), 'developer_token: "yaml-dev"\nclient_id: yaml-client\nlogin_customer_id: 123-456-7890\n');
  const c = loadCredentials({ GOOGLE_ADS_DEVELOPER_TOKEN: 'env-dev' }, home);
  assert.equal(c.developerToken, 'env-dev');
  assert.equal(c.clientId, 'yaml-client');
  assert.equal(c.loginCustomerId, '1234567890');
});

test('links between skills resolve', () => {
  for (const name of readdirSync(join(ROOT, 'skills'))) {
    const file = join(ROOT, 'skills', name, 'SKILL.md');
    if (!existsSync(file)) continue;
    for (const [, link] of readFileSync(file, 'utf8').matchAll(/\]\((\.\.?\/[^)#]+)/g)) {
      assert.ok(existsSync(resolve(dirname(file), link)), `${name} links to ${link}`);
    }
  }
});
