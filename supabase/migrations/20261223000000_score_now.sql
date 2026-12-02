-- Score a road minutes after someone asks (plan 13.8).
--
-- The scoring job runs on GitHub, set to every hour, but GitHub skips most
-- scheduled runs: it ran 1 to 4 times a day. Now asking for a score also asks
-- GitHub to start the job at once. That needs a GitHub token that can only
-- start this repository's workflows, kept in the database's Vault as
-- 'github_dispatch_token' (the owner adds it in the SQL editor; it is never
-- in a file). Without the token, or if GitHub doesn't answer, the hourly
-- schedule still picks the request up.

insert into private.app_settings (key, value)
values ('score_dispatch_url', 'https://api.github.com/repos/ethanmanco/sunday-line/actions/workflows/score-roads.yml/dispatches')
on conflict (key) do nothing;

create or replace function private.start_scoring()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  url text := (select value from private.app_settings where key = 'score_dispatch_url');
  token text;
begin
  -- A new ask, not the job putting a request back after a failed try (the schedule retries those).
  if tg_op = 'UPDATE' and old.status = 'scoring' then
    return null;
  end if;
  select decrypted_secret into token from vault.decrypted_secrets where name = 'github_dispatch_token' limit 1;
  if url is null or token is null or token = '' then
    return null;
  end if;
  perform net.http_post(
    url := url,
    body := '{"ref": "main"}'::jsonb,
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || token,
      'Accept', 'application/vnd.github+json',
      'X-GitHub-Api-Version', '2022-11-28',
      'User-Agent', 'sunday-line-score-now',
      'Content-Type', 'application/json'
    )
  );
  return null;
end;
$$;
revoke all on function private.start_scoring() from public;

create trigger road_scores_start after insert or update of status on public.road_scores
  for each row when (new.status = 'queued')
  execute function private.start_scoring();
