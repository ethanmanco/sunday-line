-- The push sender takes calls only from this database (plan 13.22).
--
-- The push function is open to the internet (it has no sign-in), so anyone
-- could make it run. Now the database sends a passphrase with each call, kept
-- in the Vault as 'push_function_secret', and the function turns away calls
-- without it. The same passphrase is set on the function as
-- PUSH_FUNCTION_SECRET. Neither is in this repo.
--
-- With no passphrase in the Vault nothing is sent, so a local database never
-- calls the live sender.

create or replace function private.push_notification()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  url text := (select value from private.app_settings where key = 'push_function_url');
  secret text := (select decrypted_secret from vault.decrypted_secrets where name = 'push_function_secret' limit 1);
begin
  if url is not null and secret is not null and secret <> ''
     and exists (select 1 from public.push_subscriptions where user_id = new.user_id) then
    perform net.http_post(
      url := url,
      body := jsonb_build_object('id', new.id),
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', secret)
    );
  end if;
  return null;
end;
$$;
