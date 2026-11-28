// @ts-check
// "Came from": which ad, ad set and campaign brought a chat, with a link to the ad
// (docs/progress/ad-source-in-chat.md, S1). Any staff member of the business may read it for a chat they can
// open (like the chat itself). Agents get names and the public link of the ad only, never spend or results;
// managers and the Business Admin also get the Meta Ads Manager link.
// Sources: the lead's first_ad_* / last_ad_* columns, the latest Meta `referral` saved with the lead (the ad's
// public post link + picture), ad names from the hourly ad sync (ad_insights_daily), "Created in CRM" (ad_launches).
const { dbRequest } = require('./db.cjs');
const { requireBusinessId, isManagerOrOwner } = require('./tenant.cjs');

/** @typedef {import('./types.cjs').Staff} Staff */
/** @typedef {Record<string, any>} Row */

const AD_ID_RE = /^\d{1,30}$/;
const LINK_HOSTS = ['facebook.com', 'fb.com', 'fb.me', 'instagram.com'];
const PICTURE_HOSTS = ['fbcdn.net', 'cdninstagram.com', 'facebook.com'];

/** An https link on one of the given sites (or their subdomains), else null. @param {unknown} raw @param {string[]} hosts */
function safeLink(raw, hosts) {
  try {
    const u = new URL(String(raw || ''));
    if (u.protocol !== 'https:' || u.username || u.password) return null;
    const h = u.hostname.toLowerCase();
    return hosts.some(d => h === d || h.endsWith(`.${d}`)) ? u.toString().slice(0, 1000) : null;
  } catch {
    return null;
  }
}

/**
 * Facebook or Instagram, from the ad's link, else from the lead's source word (which is about the FIRST ad).
 * @param {string | null} link @param {unknown} source @returns {'facebook' | 'instagram' | null}
 */
function platformOf(link, source) {
  if (link) return /(^|\.)instagram\.com$/.test(new URL(link).hostname) ? 'instagram' : 'facebook';
  const s = String(source || '');
  return /instagram/i.test(s) ? 'instagram' : /ad/i.test(s) ? 'facebook' : null;
}

/**
 * The first ad and the latest ad of one lead (pure; tested).
 * @param {Row} lead  whatsapp_leads row (first_ad_*, last_ad_*, referral, source)
 * @param {{ names?: Map<string, Row>, crmAds?: Set<string>, account?: string | null, manager?: boolean }} [ctx]
 */
function touchesOf(lead, { names = new Map(), crmAds = new Set(), account = null, manager = false } = {}) {
  const ref = lead.referral && typeof lead.referral === 'object' ? lead.referral : {};
  const refId = String(ref.source_id || '');
  /** @param {unknown} id @param {unknown} at @param {unknown} headline @param {'first' | 'latest'} which */
  const touch = (id, at, headline, which) => {
    const adId = String(id || '');
    if (!AD_ID_RE.test(adId)) return null;
    const fromRef = refId === adId; // Meta's details are kept for the latest ad only
    const adUrl = fromRef ? safeLink(ref.source_url, LINK_HOSTS) : null;
    const n = names.get(adId);
    return {
      adId,
      at: at ? String(at) : null,
      headline: String(headline || (fromRef ? ref.headline : '') || '').slice(0, 200) || null,
      adName: n?.ad_name || null,
      adsetName: n?.adset_name || null,
      campaignName: n?.campaign_name || null,
      inAccount: !!n,
      platform: platformOf(adUrl, which === 'first' ? lead.source : ''),
      adUrl,
      picture: fromRef ? safeLink(ref.thumbnail_url || ref.image_url, PICTURE_HOSTS) : null,
      createdInCrm: crmAds.has(adId),
      ...(manager && account ? { adsManagerUrl: `https://adsmanager.facebook.com/adsmanager/manage/ads?act=${account.replace(/^act_/, '')}&selected_ad_ids=${adId}` } : {}),
    };
  };
  const first = touch(lead.first_ad_id, lead.first_ad_at, lead.first_ad_headline, 'first');
  const sameAsFirst = lead.last_ad_id === lead.first_ad_id && lead.last_ad_at === lead.first_ad_at;
  const latest = sameAsFirst ? null : touch(lead.last_ad_id, lead.last_ad_at, lead.last_ad_headline, 'latest');
  return { first, latest };
}

/**
 * The "Came from" card of one chat.
 * @param {Staff} staff @param {unknown} rawPhone
 */
async function forLead(staff, rawPhone) {
  const biz = requireBusinessId(staff?.businessId);
  const phone = String(rawPhone || '').replace(/\D/g, '');
  if (!/^\d{7,15}$/.test(phone)) return { error: 'Invalid number.' };
  const lr = await dbRequest(`whatsapp_leads?business_id=eq.${biz}&phone=eq.${phone}&select=source,referral,first_ad_id,first_ad_at,first_ad_headline,last_ad_id,last_ad_at,last_ad_headline&limit=1`);
  const lead = lr.ok && Array.isArray(lr.data) ? lr.data[0] : null;
  if (!lead) return { error: 'Chat not found.', status: 404 };
  const ids = [...new Set([lead.first_ad_id, lead.last_ad_id].map(x => String(x || '')).filter(x => AD_ID_RE.test(x)))];
  if (!ids.length) return { source: null };

  const ads = require('./ads.cjs');
  const manager = isManagerOrOwner(staff.role);
  const [ins, crm, acc, adsOn] = await Promise.all([
    dbRequest(`ad_insights_daily?business_id=eq.${biz}&ad_id=in.(${ids.join(',')})&select=ad_id,ad_name,adset_name,campaign_name,date&order=date.desc&limit=60`),
    ads.crmCreatedIds(biz),
    manager ? dbRequest(`business_ad_accounts?business_id=eq.${biz}&select=ad_account_id`) : Promise.resolve(null),
    manager ? ads.adsEnabled(biz).catch(() => false) : Promise.resolve(false),
  ]);
  /** @type {Map<string, Row>} */
  const names = new Map();
  for (const r of (ins.ok && Array.isArray(ins.data) ? ins.data : [])) if (!names.has(String(r.ad_id))) names.set(String(r.ad_id), r);
  const account = acc?.ok && Array.isArray(acc.data) ? acc.data[0]?.ad_account_id || null : null;
  const { first, latest } = touchesOf(lead, { names, crmAds: crm.ads, account, manager });
  return { source: { first, latest, adsResults: manager && !!adsOn && !!account } };
}

module.exports = { forLead, touchesOf, safeLink };
