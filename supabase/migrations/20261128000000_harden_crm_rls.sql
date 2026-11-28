begin;
-- Tables CRM sans RLS : jetons OAuth et données de comptes sociaux ne doivent
-- jamais être lisibles/écrivables avec la clé publique (anon) ni par un client
-- connecté. Accès uniquement via service_role (backend).
do $$
declare t text;
begin
  foreach t in array array[
    'crm_oauth_tokens','crm_analytics','crm_media_folders','crm_schedule','crm_warmup'
  ] loop
    if to_regclass('public.' || t) is not null then
      execute format('alter table public.%I enable row level security', t);
      execute format('revoke all on table public.%I from anon, authenticated', t);
      execute format('grant all on table public.%I to service_role', t);
    end if;
  end loop;
end $$;
commit;
