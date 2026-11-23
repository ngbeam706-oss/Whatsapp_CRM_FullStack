-- Close direct browser access to chats, leads and business setup (docs/progress/hardening.md, "Browser data lock").
--
-- Why: since M1 every signed-in staff login (agents included) could read AND change its business's leads, messages,
-- notes and contact events straight through Supabase with its own token ("own business only", FOR ALL). That skipped
-- the server's rules: lead ownership (ensureCanAct), private custom fields (never to agents), STOP handling, the
-- activity log. Agents could also read the bot setup, AI settings, broadcasts and follow-ups, which their menu hides.
--
-- The dashboard never uses these tables directly: the server reads and writes all of them with the service role.
-- So they become server-only (RLS on, no policies, no grants for anon / authenticated), like every newer table.
--
-- Staff list: browsers keep reading their own row (sign-in) and the Business Admin their team, but nobody can add,
-- change or remove staff rows directly any more (the Team page goes through the server: plan limit, audit, roles).
--
-- Safe to re-run. NOTE: re-running an older phase file (20261106_*) after this one re-opens these tables; run only
-- new files.

do $$
declare
  t   text;
  pol record;
begin
  foreach t in array array[
    'whatsapp_leads', 'whatsapp_messages', 'lead_notes', 'contact_events',
    'whatsapp_bot_rules', 'whatsapp_catalog', 'ai_settings',
    'campaigns', 'campaign_recipients', 'automations', 'automation_runs'
  ]
  loop
    if to_regclass('public.' || t) is null then continue; end if;
    execute format('alter table public.%I enable row level security', t);
    for pol in select policyname from pg_policies where schemaname = 'public' and tablename = t loop
      execute format('drop policy %I on public.%I', pol.policyname, t);
    end loop;
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;

  -- The two count views read the tables above as the caller (security_invoker), so they are closed too.
  foreach t in array array['campaign_stats', 'automation_stats']
  loop
    if to_regclass('public.' || t) is null then continue; end if;
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;

  if to_regclass('public.staff_members') is not null then
    drop policy if exists "owners manage staff" on public.staff_members;
    revoke insert, update, delete, truncate on public.staff_members from anon, authenticated;
  end if;
end $$;
