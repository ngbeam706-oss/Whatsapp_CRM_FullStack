# Ad source in the chat ("where did this lead come from?") — S1 + S2 LIVE 2026-11-28, deploy 6b0ac6c8f02ba9d819b9217e (no SQL; branch `claude/ads-created-in-crm-badge-411ace`, not merged into main yet)

## Goal
When an agent opens a chat, they see at a glance **which ad, ad set and campaign** brought the customer,
with a **link to the ad** itself, so they know the offer the customer saw before replying
("Diabetes camp ad, Guntur audience, Nov campaign → the ₹2,000 HOMA-IR offer").

## What exists today
- Webhook (`server/webhook.cjs` `detectIncomingSource`): a Click-to-WhatsApp message carries Meta's
  `referral`: `source_id` (ad id), `source_type`, **`source_url`** (the public Facebook / Instagram post of the ad),
  `headline`, `body`, `media_type`, `image_url` / `video_url` / `thumbnail_url`, `ctwa_clid`.
- `whatsapp_leads.referral` keeps **only the latest** referral (overwritten each time).
- `whatsapp_leads.first_ad_id/_at/_headline` and `last_ad_*` (SQL 20261112 trigger): first ad never changes,
  latest ad updates. No URL, no campaign / ad set name.
- Inbox: chat line "From ad: “headline”", side panel "First ad / Latest ad: “headline” (date)". Plain text,
  no link, no campaign. Agents get `referral` in the contact JSON already (`inbox.cjs` `LEAD_FIELDS`) but it isn't shown.
- Campaign / ad set / ad **names** live in `ad_insights_daily` (hourly sync), only when the business has the
  Ads module and a connected ad account.

## Plan

### S1. Server: one "ad source" answer per chat (no SQL)
- New `server/adSource.cjs` `forLead(staff, phone)` → for the open chat:
  `{ first: Touch | null, latest: Touch | null }`, `Touch = { adId, at, headline, adName, adsetName, campaignName,
  platform: 'facebook' | 'instagram', adUrl, picture, createdInCrm, adsManagerUrl? }`.
  - Names: ONE query on `ad_insights_daily` (this business, `ad_id in (first, latest)`, newest row).
  - `adUrl` / `picture`: from `referral` (latest only until S3), accepted only if `https:` on
    facebook.com / fb.com / fb.me / instagram.com / fbcdn.net hosts (no `javascript:` or other sites).
  - `createdInCrm`: reuse `ads.crmCreatedIds` (badge from the last change).
  - `adsManagerUrl` (Meta Ads Manager link for the ad): **managers + Business Admin only**.
- Route `POST /api/inbox/ad-source` with `{ phone }` in the BODY (never a phone in the URL), `requireStaff`, same
  view rule as opening the chat (own business; agents may view chats assigned to others read-only, so viewing is fine).
  Cached in React Query per chat (`staleTime` 10 min), no polling.
- Agents never get spend, cost or results — names and the public ad link only.

### S2. Inbox UI
- Chat header: "From ad: “headline”" becomes a chip **“📢 Facebook ad · Diabetes camp”**; click → small popover.
- Side panel: the "Source" lines become a **"Came from"** card:
  picture thumbnail · ad name · ad set · campaign · Facebook / Instagram · date · "Created in CRM" pill,
  buttons **View the ad** (`adUrl`, new tab, `noopener noreferrer`), and for managers **Open in Ads Manager** and
  **See ad results** (`/<area>/ads/results`, ad pre-filtered). First ad and latest ad both shown when different.
- No Ads module / ad from another account: headline + "View the ad" only, names shown as "not in your ad account".
- Same card on the Leads page drawer (managers) and the Pipeline card tooltip (headline + campaign only).
- Text sizes per UI rules (`text-xs` min), skeleton while loading, `LoadError` on failure.

### S3. Keep every ad touch (SQL, optional but recommended)
- Today the first ad's link is lost once a later ad arrives (only the latest `referral` is kept).
- `supabase/migrations/2026114x_lead_ad_touches.sql`: `lead_ad_touches (business_id, phone, ad_id, source_url,
  headline, media_url, platform, ctwa_clid, at)`, server-only (RLS on, no browser grants), safe to re-run,
  backfilled from the current `referral`. Written in `logLead` next to the referral; deleted with the lead
  (Leads page delete + import Undo paths); kept 1 year like the activity log.
- The card then shows **every ad the customer came through** (newest first, max 10).

### S4. Filters (small, after S2)
- Inbox / Leads filter "Campaign" next to the existing "Ad" filter (`leadsTools.cjs`), so a manager can
  hand an agent "all chats from the Diabetes camp campaign".

## Tests (`tests/adSource.test.cjs`)
- An ad lead returns ad / ad set / campaign names and the ad link; a direct lead returns nothing.
- Agents get names + public link but no `adsManagerUrl`; managers get it.
- Another business's insights / launches never name this business's ad; another business's phone → 404.
- A `source_url` that isn't https Facebook / Instagram is dropped (no `javascript:` link).
- No phone number in any URL (body only); Platform Admin can't call it.
- S3: touch rows written per referral, server-only, removed with the lead.

## Sizes
S1 + S2: about a day (no SQL, one deploy). S3: half a day + one SQL run. S4: a couple of hours.

## Open questions for the user
1. Agents: may they see the **campaign and ad set names**, or only the ad name + link? (Plan: yes, names; no costs.)
2. Build **S3** (every ad touch, needs one SQL run) now, or start with first + latest only?
3. "Open in Ads Manager" for managers only (plan), or also agents (most agents have no Meta access, so it fails for them)?

## Done / Next / Decisions
- Decisions (user, 2026-11-28: "build S1 + S2" with the plan's defaults): agents see ad, ad set and campaign names
  + the ad link, never costs; Ads Manager link and "See the ad results" for managers + Business Admin only; S3 later.
- **Done (S1):** `server/adSource.cjs` (`forLead`, pure `touchesOf`, `safeLink`), route `POST /api/inbox/ad-source`
  `{ phone }` in `server/inboxRoutes.cjs` (any staff of the business, like opening the chat; 404 for another
  business's number). Queries: the lead, `ad_insights_daily` for the 1–2 ad ids (newest names), `ad_launches` ids
  (`ads.crmCreatedIds`), and for managers the ad account + Ads switch. Meta's link / picture come from the latest
  `referral` only, accepted only as https on facebook.com / fb.com / fb.me / instagram.com (pictures: fbcdn.net /
  cdninstagram.com). No `ctwa_clid`, spend or cost in the answer.
- **Done (S2):** `src/AdSource.tsx`: `AdSourceCard` (first ad + latest ad when different: picture, ad name,
  headline, ad set, campaign, Facebook / Instagram, date, "Created in CRM"; buttons View the ad / Ads Manager;
  "See the ad results" once at the bottom) and `AdSourceChip` (chat header, its own line under the number so a
  long header never hides it; opens the card in a `Modal`, a bottom sheet on phones). Inbox: chip + card in the
  details panel (replaces the old "First ad / Latest ad" text lines). Leads page drawer: the card. Pipeline card:
  the latest ad headline after the source (no extra request per card). Loaded once per chat (React Query, 10 min).
- Tests: `tests/adSource.test.cjs` (5): agent vs manager fields, newest names, other business never named or
  marked, 404 / 400 / 401, same ad once, ad outside the account, unsafe links and picture hosts dropped.
  Full suite 614/614, typecheck, lint (no warnings in these files), build. Checked visually on a temporary local
  page with sample data (desktop + phone bottom sheet); NOT yet seen signed in on real chats.
- Next: commit + deploy (ask first), check on a real ad chat; S3 (every ad touch, SQL) and S4 (campaign filter) when wanted.
