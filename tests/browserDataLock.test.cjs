// SQL 20261145: signed-in browsers (agents, managers, the Business Admin) can no longer read or change chats, leads,
// notes, the bot setup, AI settings, broadcasts or follow-ups straight through Supabase. Only the server can.
const test = require('node:test');
const assert = require('node:assert');
const { freshDb, migrationSql, asUser } = require('./helpers/pgHarness.cjs');

const AROGYA = 'a0000000-0000-4000-8000-000000000001';
const LOCK = '20261145_lock_browser_data.sql';
const SERVER_ONLY = [
  'whatsapp_leads', 'whatsapp_messages', 'lead_notes', 'contact_events', 'whatsapp_bot_rules', 'whatsapp_catalog',
  'ai_settings', 'campaigns', 'campaign_recipients', 'automations', 'automation_runs', 'campaign_stats', 'automation_stats',
];

let db;
const ids = {};

async function addUser(email) {
  return (await db.query('insert into auth.users (email) values ($1) returning id', [email])).rows[0].id;
}

test.before(async () => {
  db = await freshDb();
  await db.exec(migrationSql(LOCK)); // twice in a row: safe to re-run
  for (const role of ['owner', 'manager', 'agent']) {
    ids[role] = await addUser(`${role}@arogya.test`);
    await db.query('insert into public.staff_members (user_id, email, role, business_id) values ($1, $2, $3, $4)', [ids[role], `${role}@arogya.test`, role, AROGYA]);
  }
  ids.stranger = await addUser('stranger@nowhere.test');
  // The server (service role) still writes everything.
  await db.query(`insert into public.whatsapp_leads (business_id, phone, name, stage, custom) values ($1, '919000000001', 'Ravi', 'new', '{"pan_card":"PRIVATE"}')`, [AROGYA]);
  await db.query(`insert into public.whatsapp_messages (business_id, message_id, direction, sender, recipient, body, contact_phone) values ($1, 'wamid.lock1', 'inbound', '919000000001', 'biz', 'hello', '919000000001')`, [AROGYA]);
  await db.query(`insert into public.lead_notes (business_id, phone, author, body) values ($1, '919000000001', 'owner@arogya.test', 'VIP')`, [AROGYA]);
});

test('no staff role can read the server-only tables from the browser', async () => {
  for (const role of ['agent', 'manager', 'owner']) {
    for (const t of SERVER_ONLY) {
      await assert.rejects(asUser(db, ids[role], () => db.query(`select * from public.${t} limit 1`)), /permission denied/, `${role} read ${t}`);
    }
  }
});

test('an agent cannot read private custom fields or reassign / re-stage / delete a lead directly', async () => {
  await assert.rejects(asUser(db, ids.agent, () => db.query("select custom from public.whatsapp_leads")), /permission denied/);
  await assert.rejects(asUser(db, ids.agent, () => db.query("update public.whatsapp_leads set assigned_to = 'agent@arogya.test', stage = 'won'")), /permission denied/);
  await assert.rejects(asUser(db, ids.agent, () => db.query("delete from public.whatsapp_leads")), /permission denied/);
  await assert.rejects(asUser(db, ids.agent, () => db.query(`insert into public.whatsapp_messages (message_id, direction, sender, recipient, body) values ('fake', 'outbound', 'biz', '919000000001', 'x')`)), /permission denied/);
  const lead = await db.query("select assigned_to, stage, custom from public.whatsapp_leads where phone = '919000000001'");
  assert.equal(lead.rows[0].assigned_to, null);
  assert.equal(lead.rows[0].stage, 'new');
  assert.equal(lead.rows[0].custom.pan_card, 'PRIVATE');
});

test('no policies are left on the locked tables', async () => {
  const r = await db.query('select tablename, policyname from pg_policies where schemaname = $1 and tablename = any($2)', ['public', SERVER_ONLY]);
  assert.deepEqual(r.rows, []);
});

test('sign-in still works: each login reads its own staff row and business; the Business Admin sees the team', async () => {
  const own = await asUser(db, ids.agent, () => db.query('select role, business_id from public.staff_members'));
  assert.deepEqual(own.rows.map(r => r.role), ['agent']);
  // The server's requireStaff reads staff_members with the business embedded, using the user's token.
  const biz = await asUser(db, ids.agent, () => db.query('select name, status from public.businesses'));
  assert.equal(biz.rows.length, 1);
  const team = await asUser(db, ids.owner, () => db.query('select role from public.staff_members order by role'));
  assert.deepEqual(team.rows.map(r => r.role), ['agent', 'manager', 'owner']);
});

test('nobody adds, promotes or removes staff directly (the Team page goes through the server)', async () => {
  await assert.rejects(asUser(db, ids.owner, () => db.query("insert into public.staff_members (user_id, email, role, business_id) values ($1, 'stranger@nowhere.test', 'manager', $2)", [ids.stranger, AROGYA])), /permission denied/);
  await assert.rejects(asUser(db, ids.owner, () => db.query("update public.staff_members set role = 'owner' where user_id = $1", [ids.agent])), /permission denied/);
  await assert.rejects(asUser(db, ids.owner, () => db.query('delete from public.staff_members where user_id = $1', [ids.agent])), /permission denied/);
  await assert.rejects(asUser(db, ids.agent, () => db.query("update public.staff_members set role = 'owner' where user_id = $1", [ids.agent])), /permission denied/);
  const r = await db.query('select role from public.staff_members where user_id = $1', [ids.agent]);
  assert.equal(r.rows[0].role, 'agent');
});

test('the server (service role) still reads and writes everything', async () => {
  await db.query("update public.whatsapp_leads set stage = 'working' where phone = '919000000001'");
  const n = await db.query('select count(*)::int as n from public.whatsapp_messages');
  assert.ok(n.rows[0].n >= 1);
});
