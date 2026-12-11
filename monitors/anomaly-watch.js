#!/usr/bin/env node
'use strict';
/**
 * Read-only Google Ads anomaly watcher.
 *
 * Compares yesterday with the seven days before it and prints one line per
 * problem. Claude Code shows each line as a notification. It prints nothing
 * when there is nothing to report.
 *
 * Needs GOOGLE_ADS_CUSTOMER_ID (the account to watch) plus API credentials,
 * from the environment or ~/google-ads.yaml.
 *
 *   GOOGLEADSAGENT_DISABLE_MONITOR=1        turn it off
 *   GOOGLEADSAGENT_MONITOR_INTERVAL_MS      time between checks (default 15 min)
 *   GOOGLEADSAGENT_API_VERSION              Google Ads API version
 */
const { readFileSync } = require('fs');
const { homedir } = require('os');
const { join } = require('path');

const RULES = {
  cpaSpike: 0.20, minBaselineConversions: 5,
  ctrDrop: 0.15, minImpressions: 200, minBaselineImpressions: 1000,
  zeroConversionSpend: 50,
  budgetLost: 0.80,
};

const digits = (v) => String(v || '').replace(/\D/g, '');

function loadCredentials(env = process.env, home = homedir()) {
  const yaml = {};
  try {
    const path = env.GOOGLE_ADS_CREDENTIALS || join(home, 'google-ads.yaml');
    for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^([a-z_]+)\s*:\s*(.*?)\s*$/);
      if (m) yaml[m[1]] = m[2].replace(/^(["'])(.*)\1$/, '$2');
    }
  } catch (_) { /* the environment may have everything */ }
  return {
    developerToken: env.GOOGLE_ADS_DEVELOPER_TOKEN || yaml.developer_token,
    clientId: env.GOOGLE_ADS_CLIENT_ID || yaml.client_id,
    clientSecret: env.GOOGLE_ADS_CLIENT_SECRET || yaml.client_secret,
    refreshToken: env.GOOGLE_ADS_REFRESH_TOKEN || yaml.refresh_token,
    loginCustomerId: digits(env.GOOGLE_ADS_LOGIN_CUSTOMER_ID || yaml.login_customer_id),
    customerId: digits(env.GOOGLE_ADS_CUSTOMER_ID),
  };
}

const isoDay = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const daysAgo = (n, now) => isoDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() - n));

function findAnomalies(rows, yesterday, rules = RULES) {
  const campaigns = new Map();
  for (const row of rows) {
    const id = row.campaign.id;
    if (!campaigns.has(id)) {
      const blank = () => ({ cost: 0, conversions: 0, clicks: 0, impressions: 0 });
      campaigns.set(id, { id, name: row.campaign.name, currency: row.customer?.currencyCode || '', day: blank(), base: blank(), lost: 0 });
    }
    const c = campaigns.get(id);
    const m = row.metrics || {};
    const isDay = row.segments.date === yesterday;
    const into = isDay ? c.day : c.base;
    into.cost += Number(m.costMicros || 0) / 1e6;
    into.conversions += Number(m.conversions || 0);
    into.clicks += Number(m.clicks || 0);
    into.impressions += Number(m.impressions || 0);
    if (isDay) c.lost = Number(m.searchBudgetLostImpressionShare || 0);
  }

  const found = [];
  const pct = (n) => `${Math.round(n * 100)}%`;
  for (const { id, name, currency, day, base, lost } of campaigns.values()) {
    const money = (n) => `${n.toFixed(2)} ${currency}`.trim();
    const add = (rule, text) => found.push({ key: `${rule}:${id}`, text: `Campaign "${name}": ${text}` });

    if (day.conversions > 0 && base.conversions >= rules.minBaselineConversions) {
      const cpa = day.cost / day.conversions;
      const before = base.cost / base.conversions;
      if (before > 0 && cpa > before * (1 + rules.cpaSpike)) {
        add('cpa', `cost per conversion was ${money(cpa)} yesterday, up ${pct(cpa / before - 1)} from ${money(before)} over the prior 7 days`);
      }
    }
    if (day.impressions >= rules.minImpressions && base.impressions >= rules.minBaselineImpressions) {
      const ctr = day.clicks / day.impressions;
      const before = base.clicks / base.impressions;
      if (before > 0 && ctr < before * (1 - rules.ctrDrop)) {
        add('ctr', `click-through rate was ${(ctr * 100).toFixed(2)}% yesterday, down ${pct(1 - ctr / before)} from ${(before * 100).toFixed(2)}% over the prior 7 days`);
      }
    }
    if (day.conversions === 0 && day.cost > rules.zeroConversionSpend) {
      add('zero', `spent ${money(day.cost)} yesterday with no conversions`);
    }
    if (lost > rules.budgetLost) add('budget', `lost ${pct(lost)} of search impression share to budget yesterday`);
  }
  return found;
}

function createWatcher({ creds, apiVersion = 'v25', fetchFn = fetch }) {
  let token = null;

  async function accessToken() {
    if (token && Date.now() < token.expires) return token.value;
    const resp = await fetchFn('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'refresh_token', refresh_token: creds.refreshToken,
        client_id: creds.clientId, client_secret: creds.clientSecret,
      }).toString(),
    });
    const data = await resp.json();
    if (!resp.ok) throw new Error(`Google sign-in failed: ${data.error || resp.status}`);
    token = { value: data.access_token, expires: Date.now() + (data.expires_in - 60) * 1000 };
    return token.value;
  }

  async function query(gaql) {
    const headers = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${await accessToken()}`,
      'developer-token': creds.developerToken,
    };
    if (creds.loginCustomerId) headers['login-customer-id'] = creds.loginCustomerId;
    const resp = await fetchFn(
      `https://googleads.googleapis.com/${apiVersion}/customers/${creds.customerId}/googleAds:searchStream`,
      { method: 'POST', headers, body: JSON.stringify({ query: gaql }) },
    );
    const data = await resp.json();
    if (!resp.ok) {
      const err = (Array.isArray(data) ? data[0] : data).error || {};
      throw new Error(err.details?.[0]?.errors?.[0]?.message || err.message || `HTTP ${resp.status}`);
    }
    return data.flatMap((chunk) => chunk.results || []);
  }

  return async function check(now = new Date()) {
    const yesterday = daysAgo(1, now);
    const rows = await query(`
      SELECT customer.currency_code, campaign.id, campaign.name, segments.date,
             metrics.cost_micros, metrics.conversions, metrics.clicks,
             metrics.impressions, metrics.search_budget_lost_impression_share
      FROM campaign
      WHERE segments.date BETWEEN '${daysAgo(8, now)}' AND '${yesterday}'
        AND campaign.status = 'ENABLED'`);
    const found = findAnomalies(rows, yesterday);
    const disapproved = await query(`
      SELECT campaign.name, ad_group.name, ad_group_ad.ad.id
      FROM ad_group_ad
      WHERE ad_group_ad.policy_summary.approval_status = 'DISAPPROVED'
        AND ad_group_ad.status = 'ENABLED'
        AND ad_group.status = 'ENABLED'
        AND campaign.status = 'ENABLED'
      LIMIT 50`);
    for (const r of disapproved) {
      found.push({ key: `ad:${r.adGroupAd.ad.id}`, text: `Campaign "${r.campaign.name}", ad group "${r.adGroup.name}": ad ${r.adGroupAd.ad.id} is disapproved` });
    }
    return { day: yesterday, found };
  };
}

async function main() {
  if (process.env.GOOGLEADSAGENT_DISABLE_MONITOR === '1') return;
  const creds = loadCredentials();
  const missing = Object.entries({
    GOOGLE_ADS_CUSTOMER_ID: creds.customerId, GOOGLE_ADS_DEVELOPER_TOKEN: creds.developerToken,
    GOOGLE_ADS_CLIENT_ID: creds.clientId, GOOGLE_ADS_CLIENT_SECRET: creds.clientSecret,
    GOOGLE_ADS_REFRESH_TOKEN: creds.refreshToken,
  }).filter(([, v]) => !v).map(([k]) => k);
  if (missing.length) {
    console.error(`Google Ads anomaly watch is off. Not set: ${missing.join(', ')}`);
    return;
  }
  const check = createWatcher({ creds, apiVersion: process.env.GOOGLEADSAGENT_API_VERSION || undefined });
  const interval = Math.max(60000, Number(process.env.GOOGLEADSAGENT_MONITOR_INTERVAL_MS) || 900000);
  const reported = new Set(); // each problem is reported once per day
  let lastError = null;
  const tick = async () => {
    try {
      const { day, found } = await check();
      lastError = null;
      for (const a of found) {
        const key = `${day}:${a.key}`;
        if (reported.has(key)) continue;
        reported.add(key);
        console.log(`Google Ads: ${a.text.replace(/\s+/g, ' ')}`);
      }
    } catch (e) {
      if (e.message !== lastError) console.log(`Google Ads anomaly check failed: ${e.message}`);
      lastError = e.message;
    }
  };
  await tick();
  setInterval(tick, interval);
}

if (require.main === module) main();
module.exports = { loadCredentials, findAnomalies, createWatcher };
