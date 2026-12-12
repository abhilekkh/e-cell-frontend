begin;

alter table public.business_mandate_problem_statements
  add column if not exists company_name text,
  add column if not exists attachment_path text,
  add column if not exists is_published boolean not null default false,
  add column if not exists published_at timestamptz,
  add column if not exists updated_at timestamptz not null default now();

-- Keep pre-existing sample rows as drafts until organizers post them to the main site.
update public.business_mandate_problem_statements
set is_published = false
where published_at is null;

alter table public.business_mandate_problem_statements enable row level security;

revoke all on table public.business_mandate_problem_statements from public, anon, authenticated;
grant select on table public.business_mandate_problem_statements to anon, authenticated;
grant insert, update, delete on table public.business_mandate_problem_statements to authenticated;

drop policy if exists "Anyone can read active Business Mandate problem statements"
  on public.business_mandate_problem_statements;
drop policy if exists "Anyone can read published Business Mandate problem statements"
  on public.business_mandate_problem_statements;
drop policy if exists "Organizers can read all Business Mandate problem statements"
  on public.business_mandate_problem_statements;
drop policy if exists "Organizers can insert Business Mandate problem statements"
  on public.business_mandate_problem_statements;
drop policy if exists "Organizers can update Business Mandate problem statements"
  on public.business_mandate_problem_statements;
drop policy if exists "Organizers can delete Business Mandate problem statements"
  on public.business_mandate_problem_statements;

create policy "Anyone can read published Business Mandate problem statements"
  on public.business_mandate_problem_statements
  for select
  to anon, authenticated
  using (is_active = true and is_published = true);

create policy "Organizers can read all Business Mandate problem statements"
  on public.business_mandate_problem_statements
  for select
  to authenticated
  using ((select public.is_business_mandate_admin()));

create policy "Organizers can insert Business Mandate problem statements"
  on public.business_mandate_problem_statements
  for insert
  to authenticated
  with check ((select public.is_business_mandate_admin()));

create policy "Organizers can update Business Mandate problem statements"
  on public.business_mandate_problem_statements
  for update
  to authenticated
  using ((select public.is_business_mandate_admin()))
  with check ((select public.is_business_mandate_admin()));

create policy "Organizers can delete Business Mandate problem statements"
  on public.business_mandate_problem_statements
  for delete
  to authenticated
  using ((select public.is_business_mandate_admin()));

insert into storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
values (
  'business-mandate-ps-files',
  'business-mandate-ps-files',
  true,
  20971520,
  array['application/pdf']
)
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Organizers can upload problem statement PDFs"
  on storage.objects;
drop policy if exists "Organizers can update problem statement PDFs"
  on storage.objects;
drop policy if exists "Organizers can delete problem statement PDFs"
  on storage.objects;

create policy "Organizers can upload problem statement PDFs"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'business-mandate-ps-files'
    and name ~ '^[a-z0-9-]+/[a-z0-9._-]+[.]pdf$'
    and (select public.is_business_mandate_admin())
  );

create policy "Organizers can update problem statement PDFs"
  on storage.objects
  for update
  to authenticated
  using (
    bucket_id = 'business-mandate-ps-files'
    and (select public.is_business_mandate_admin())
  )
  with check (
    bucket_id = 'business-mandate-ps-files'
    and name ~ '^[a-z0-9-]+/[a-z0-9._-]+[.]pdf$'
    and (select public.is_business_mandate_admin())
  );

create policy "Organizers can delete problem statement PDFs"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'business-mandate-ps-files'
    and (select public.is_business_mandate_admin())
  );

create table if not exists public.business_mandate_updates (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(trim(title)) between 1 and 140),
  message text not null check (char_length(trim(message)) between 1 and 4000),
  category text not null default 'announcement' check (
    category in ('announcement', 'problem_statements', 'deadline', 'results')
  ),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

alter table public.business_mandate_updates enable row level security;

revoke all on table public.business_mandate_updates from public, anon, authenticated;
grant select, insert, delete on table public.business_mandate_updates to authenticated;

drop policy if exists "Registered teams and organizers can read updates"
  on public.business_mandate_updates;
drop policy if exists "Organizers can insert team updates"
  on public.business_mandate_updates;
drop policy if exists "Organizers can delete team updates"
  on public.business_mandate_updates;

create policy "Registered teams and organizers can read updates"
  on public.business_mandate_updates
  for select
  to authenticated
  using (
    (select public.is_business_mandate_admin())
    or exists (
      select 1
      from public.business_mandate_teams as team
      where team.lead_user_id = (select auth.uid())
    )
  );

create policy "Organizers can insert team updates"
  on public.business_mandate_updates
  for insert
  to authenticated
  with check ((select public.is_business_mandate_admin()));

create policy "Organizers can delete team updates"
  on public.business_mandate_updates
  for delete
  to authenticated
  using ((select public.is_business_mandate_admin()));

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
      select
        team.id as team_id,
        team.team_name,
        team.college,
        team.members,
        (
          sub.deck_path is not null
          or deck.id is not null
        ) as has_deck,
        (
          sub.video_path is not null
          or video_obj.name is not null
        ) as has_video,
        coalesce(sub.video_path, video_obj.name) as video_path,
        sub.problem_statement_code,
        sub.problem_statement_title,
        coalesce(sub.submitted_at, deck.created_at) as submitted_at,
        result.status,
        result.published_at
      from public.business_mandate_teams as team
      left join public.business_mandate_submissions as sub
        on sub.team_id = team.id
      left join storage.objects as deck
        on deck.bucket_id = 'business-mandate-decks'
       and deck.name = team.id::text || '/pitch-deck.pdf'
      left join lateral (
        select obj.name
        from storage.objects as obj
        where obj.bucket_id = 'business-mandate-videos'
          and obj.name like team.id::text || '/pitch-video.%'
        order by obj.created_at desc
        limit 1
      ) as video_obj on true
      left join public.business_mandate_round1_results as result
        on result.team_id = team.id
    ) as review
  ), '[]'::jsonb);
end;
$$;

commit;
