begin;

alter table public.business_mandate_submissions
  drop constraint if exists business_mandate_submissions_deck_path_check,
  drop constraint if exists business_mandate_submissions_video_path_check,
  add constraint business_mandate_submissions_deck_path_check
    check (deck_path ~ '^[0-9a-f-]{36}/([0-9a-f-]{36}/)?pitch-deck[.]pdf$'),
  add constraint business_mandate_submissions_video_path_check
    check (video_path is null or video_path ~ '^[0-9a-f-]{36}/([0-9a-f-]{36}/)?pitch-video[.](mp4|webm|mov)$'),
  add column slide_count integer check (slide_count between 1 and 12);

-- Only the server can finalize the exact immutable objects it has verified.
revoke insert on public.business_mandate_submissions from anon, authenticated;
drop policy if exists "Team leads can insert their own Round 1 submission"
  on public.business_mandate_submissions;
grant insert on public.business_mandate_submissions to service_role;

create function public.business_mandate_check_submission()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.submitted_at := clock_timestamp();
  if new.submitted_at >= '2027-01-11 00:00:00+05:30'::timestamptz then
    raise exception 'Round 1 submissions are closed' using errcode = 'BM001';
  end if;
  if new.slide_count is null then
    raise exception 'A verified slide count is required' using errcode = '23514';
  end if;
  if new.deck_path !~ ('^' || new.team_id::text || '/[0-9a-f-]{36}/pitch-deck[.]pdf$')
    or not exists (
      select 1 from storage.objects
      where bucket_id = 'business-mandate-decks' and name = new.deck_path
    )
    or (new.video_path is not null and (
      new.video_path !~ ('^' || split_part(new.deck_path, '/', 1) || '/' ||
        split_part(new.deck_path, '/', 2) || '/pitch-video[.](mp4|webm|mov)$')
      or not exists (
        select 1 from storage.objects
        where bucket_id = 'business-mandate-videos' and name = new.video_path
      )
    ))
  then
    raise exception 'Uploaded files do not match the submission' using errcode = '23514';
  end if;
  select title into new.problem_statement_title
  from public.business_mandate_problem_statements
  where code = new.problem_statement_code and is_active and is_published;
  if not found then
    raise exception 'The selected problem statement is unavailable' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger business_mandate_validate_submission
before insert on public.business_mandate_submissions
for each row execute function public.business_mandate_check_submission();

create policy "Team leads can upload a Round 1 attempt"
  on storage.objects for insert to authenticated
  with check (bucket_id in ('business-mandate-decks', 'business-mandate-videos'));

-- Restrictive policies also constrain older policies installed for these buckets.
create policy "Round 1 upload requirements"
  on storage.objects as restrictive for insert to anon, authenticated
  with check (
    bucket_id not in ('business-mandate-decks', 'business-mandate-videos')
    or (
      current_user = 'authenticated'
      and clock_timestamp() < '2027-01-11 00:00:00+05:30'::timestamptz
      and (
        (bucket_id = 'business-mandate-decks' and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/pitch-deck[.]pdf$')
        or (bucket_id = 'business-mandate-videos' and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/pitch-video[.](mp4|webm|mov)$')
      )
      and exists (
        select 1 from public.business_mandate_teams as team
        where team.id::text = split_part(name, '/', 1)
          and team.lead_user_id = (select auth.uid())
          and not exists (
            select 1 from public.business_mandate_submissions as submission
            where submission.team_id = team.id
          )
      )
    )
  );

create policy "Round 1 attempt files cannot be replaced"
  on storage.objects as restrictive for update to anon, authenticated
  using (bucket_id not in ('business-mandate-decks', 'business-mandate-videos'))
  with check (bucket_id not in ('business-mandate-decks', 'business-mandate-videos'));

create policy "Round 1 attempt files cannot be deleted by participants"
  on storage.objects as restrictive for delete to anon, authenticated
  using (bucket_id not in ('business-mandate-decks', 'business-mandate-videos'));

create policy "Team leads and organizers can read Round 1 attempt files"
  on storage.objects for select to authenticated
  using (
    bucket_id in ('business-mandate-decks', 'business-mandate-videos')
    and (
      (select public.is_business_mandate_admin())
      or exists (
        select 1 from public.business_mandate_teams as team
        where team.id::text = split_part(name, '/', 1)
          and team.lead_user_id = (select auth.uid())
      )
    )
  );

create or replace function public.business_mandate_review_teams()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_business_mandate_admin() then
    raise exception 'Organizer access required' using errcode = '42501';
  end if;

  return coalesce((
    select jsonb_agg(to_jsonb(review) order by review.team_name, review.team_id)
    from (
      select team.id as team_id, team.team_name, team.college, team.members,
             sub.deck_path is not null as has_deck,
             sub.video_path is not null as has_video, sub.video_path,
             sub.problem_statement_code, sub.problem_statement_title, sub.submitted_at,
             result.status, result.published_at
      from public.business_mandate_teams as team
      left join public.business_mandate_submissions as sub on sub.team_id = team.id
      left join public.business_mandate_round1_results as result on result.team_id = team.id
    ) as review
  ), '[]'::jsonb);
end;
$$;

commit;
