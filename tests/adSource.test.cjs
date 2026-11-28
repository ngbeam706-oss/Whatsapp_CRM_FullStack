// "Came from" in the chat (docs/progress/ad-source-in-chat.md, S1): which ad / ad set / campaign brought a chat and a
// link to the ad. Agents get names + the public link only; managers also the Ads Manager link; nothing from another
// business; links that aren't https Facebook / Instagram are dropped; the number goes in the body.
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert');
const http = require('node:http');

const A = 'a0000000-0000-4000-8000-000000000001';
const B = 'b0000000-0000-4000-8000-000000000002';
process.env.APP_SECRET = 'server_encryption_secret_long_enough';
process.env.VITE_SUPABASE_URL = 'http://fake.supabase';
process.env.VITE_SUPABASE_ANON_KEY = 'sb_publishable_test';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'sb_secret_test';

const app = require('../server/app.cjs');
const limits = require('../server/limits.cjs');
const adSource = require('../server/adSource.cjs');
const { _setStaffForToken } = require('../server/auth.cjs');

const PHONE = '919000000001';
let db;
const lead = (extra) => ({ business_id: A, phone: PHONE, source: 'Instagram Ad', first_ad_id: '301', first_ad_at: '2026-11-01T05:00:00Z', first_ad_headline: 'Knee camp', last_ad_id: '302', last_ad_at: '2026-11-20T05:00:00Z', last_ad_headline: 'Diabetes camp',
  referral: { source_id: '302', source_type: 'ad', source_url: 'https://fb.me/abc123', headline: 'Diabetes camp', image_url: 'https://scontent.xx.fbcdn.net/v/pic.jpg', ctwa_clid: 'clid' }, ...extra });
function seed() {
  db = {
    plans: [{ id: 'pro', name: 'Pro', ads_enabled: true }],
    businesses: [{ id: A, name: 'Sunrise', status: 'active', plan_id: 'pro', limit_overrides: {} }, { id: B, name: 'Lotus', status: 'active', plan_id: 'pro', limit_overrides: {} }],
    business_ad_accounts: [{ business_id: A, ad_account_id: 'act_1111', currency: 'INR' }],
    whatsapp_leads: [lead(), { business_id: B, phone: '919000000009', first_ad_id: '302', last_ad_id: '302' }],
    ad_insights_daily: [
      { business_id: A, ad_id: '301', date: '2026-11-01', ad_name: 'Knee video', adset_name: 'Guntur 25-55', campaign_name: 'Knee pain camp' },
      { business_id: A, ad_id: '302', date: '2026-11-19', ad_name: 'Old name', adset_name: 'Old set', campaign_name: 'Old camp' },
      { business_id: A, ad_id: '302', date: '2026-11-20', ad_name: 'Diabetes photo', adset_name: 'Vijayawada', campaign_name: 'Diabetes camp Nov' },
      // Another business's sync of the same ad id must never name this business's ad.
      { business_id: B, ad_id: '301', date: '2026-11-25', ad_name: 'LOTUS SECRET', adset_name: 'LOTUS SET', campaign_name: 'LOTUS CAMP' },
    ],
    ad_launches: [{ business_id: A, campaign_id: '9', adset_id: '8', ad_id: '302' }, { business_id: B, campaign_id: '7', adset_id: '6', ad_id: '301' }],
    audit_log: [],
  };
  limits.clearCache();
}
const json = (d, status = 200) => new Response(JSON.stringify(d), { status, headers: { 'Content-Type': 'application/json' } });
global.fetch = async (url, opts = {}) => {
  const u = String(url);
  if (!u.startsWith('http://fake.supabase/rest/v1/')) return json({}, 503);
  const [table, qs = ''] = u.slice('http://fake.supabase/rest/v1/'.length).split('?');
  const p = [...new URLSearchParams(qs).entries()].filter(([k]) => !['select', 'order', 'limit', 'offset'].includes(k));
  const rows = db[table] || (db[table] = []);
  const hit = rows.filter(r => p.every(([k, v]) => {
    const val = r[k] == null ? null : String(r[k]);
    if (v.startsWith('eq.')) return val === v.slice(3);
    if (v.startsWith('in.(')) return v.slice(4, -1).split(',').includes(val);
    return true;
  }));
  if ((opts.method || 'GET') === 'GET') {
    const order = new URLSearchParams(qs).get('order');
    if (order === 'date.desc') hit.sort((x, y) => String(y.date).localeCompare(String(x.date)));
    return json(hit);
  }
  return json([]);
};
let server, base;
before(async () => { server = app.listen(0); await new Promise(r => server.once('listening', r)); base = `http://127.0.0.1:${server.address().port}`; });
after(() => server.close());
beforeEach(seed);
function request(method, path, token, body) {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? null : JSON.stringify(body);
    const req = http.request(`${base}${path}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(data ? { 'Content-Length': Buffer.byteLength(data) } : {}) } },
      (res) => { let t = ''; res.setEncoding('utf8'); res.on('data', c => { t += c; }); res.on('end', () => { let j = null; try { j = JSON.parse(t); } catch { /* text */ } resolve({ status: res.statusCode, text: t, json: j }); }); });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}
_setStaffForToken('s-agent', { id: 'u1', email: 'agent@sun.test', role: 'agent', businessId: A, businessName: 'Sunrise' });
_setStaffForToken('s-manager', { id: 'u2', email: 'manager@sun.test', role: 'manager', businessId: A, businessName: 'Sunrise' });
_setStaffForToken('l-owner', { id: 'u3', email: 'owner@lotus.test', role: 'owner', businessId: B, businessName: 'Lotus' });

test('an agent sees the first and latest ad with ad set, campaign and the ad link, but no Ads Manager link or results', async () => {
  const r = await request('POST', '/api/inbox/ad-source', 's-agent', { phone: PHONE });
  assert.equal(r.status, 200, r.text);
  const { first, latest, adsResults } = r.json.source;
  assert.deepEqual([first.adId, first.adName, first.adsetName, first.campaignName], ['301', 'Knee video', 'Guntur 25-55', 'Knee pain camp']);
  assert.deepEqual([latest.adId, latest.adName, latest.adsetName, latest.campaignName], ['302', 'Diabetes photo', 'Vijayawada', 'Diabetes camp Nov'], 'newest synced names');
  assert.equal(latest.adUrl, 'https://fb.me/abc123');
  assert.equal(latest.picture, 'https://scontent.xx.fbcdn.net/v/pic.jpg');
  assert.equal(latest.platform, 'facebook');
  assert.equal(first.platform, 'instagram', 'first ad from the lead source word');
  assert.equal(first.adUrl, null, 'Meta details are kept for the latest ad only');
  assert.equal(latest.createdInCrm, true);
  assert.equal(first.createdInCrm, false, 'another business launch never marks this ad');
  assert.ok(!('adsManagerUrl' in first) && !('adsManagerUrl' in latest));
  assert.equal(adsResults, false);
  assert.ok(!r.text.includes('LOTUS'), 'nothing from another business');
  assert.ok(!r.text.includes('clid') && !/spend|cost/i.test(r.text), 'no click id, spend or cost');
});

test('managers also get the Ads Manager link of the ad and the ad results', async () => {
  const r = await request('POST', '/api/inbox/ad-source', 's-manager', { phone: PHONE });
  const { first, latest, adsResults } = r.json.source;
  assert.equal(latest.adsManagerUrl, 'https://adsmanager.facebook.com/adsmanager/manage/ads?act=1111&selected_ad_ids=302');
  assert.match(first.adsManagerUrl, /selected_ad_ids=301$/);
  assert.equal(adsResults, true);
});

test('another business chat is not found; a chat without an ad has no source; a bad number is refused', async () => {
  assert.equal((await request('POST', '/api/inbox/ad-source', 'l-owner', { phone: PHONE })).status, 404);
  db.whatsapp_leads.push({ business_id: A, phone: '919000000002', source: 'Direct WhatsApp' });
  assert.deepEqual((await request('POST', '/api/inbox/ad-source', 's-agent', { phone: '919000000002' })).json.source, null);
  assert.equal((await request('POST', '/api/inbox/ad-source', 's-agent', { phone: 'abc' })).status, 400);
  assert.equal((await request('POST', '/api/inbox/ad-source', null, { phone: PHONE })).status, 401);
});

test('the same ad first and latest shows once; an ad not in the connected account has no names', async () => {
  db.whatsapp_leads[0] = lead({ last_ad_id: '301', last_ad_at: '2026-11-01T05:00:00Z', first_ad_id: '301', referral: { source_id: '301', source_url: 'https://www.instagram.com/p/xyz/' } });
  let s = (await request('POST', '/api/inbox/ad-source', 's-agent', { phone: PHONE })).json.source;
  assert.equal(s.latest, null);
  assert.equal(s.first.adUrl, 'https://www.instagram.com/p/xyz/');
  assert.equal(s.first.platform, 'instagram');
  db.ad_insights_daily = [];
  s = (await request('POST', '/api/inbox/ad-source', 's-agent', { phone: PHONE })).json.source;
  assert.equal(s.first.inAccount, false);
  assert.equal(s.first.campaignName, null);
  assert.equal(s.first.headline, 'Knee camp');
});

test('pure: only https Facebook / Instagram links and Meta picture hosts are kept', () => {
  const hosts = ['facebook.com', 'fb.com', 'fb.me', 'instagram.com'];
  for (const ok of ['https://fb.me/x', 'https://www.facebook.com/123/posts/4', 'https://l.instagram.com/?u=1', 'https://m.facebook.com/x']) assert.ok(adSource.safeLink(ok, hosts), ok);
  for (const bad of ['javascript:alert(1)', 'http://fb.me/x', 'https://evil.com/fb.me', 'https://facebook.com.evil.com/', 'https://user:pw@fb.me/x', 'data:text/html,x', '', null]) assert.equal(adSource.safeLink(bad, hosts), null, String(bad));
  const { latest } = adSource.touchesOf(lead({ referral: { source_id: '302', source_url: 'javascript:alert(1)', image_url: 'https://evil.com/x.png' } }));
  assert.equal(latest.adUrl, null);
  assert.equal(latest.picture, null);
});
