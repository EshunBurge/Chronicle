-- Chronicle on Supabase. Paste this whole file into the SQL Editor and run it once.
-- It is safe to run again. Every table is prefixed "chron_" so other apps can share the project.
-- Privacy is enforced here, by row level security, not by the app: the key in the web page is public.

create table if not exists public.chron_profiles (
  user_id uuid primary key references auth.users on delete cascade,
  display_name text not null default '' check (char_length(display_name) <= 80),
  username text unique check (username ~ '^[a-z0-9_]{3,32}$'),
  bio text not null default '' check (char_length(bio) <= 2000),
  avatar_image_id uuid,
  favorite_categories text[] not null default '{}',
  favorite_genres text[] not null default '{}' check (cardinality(favorite_genres) <= 30),
  is_public boolean not null default false,
  onboarded boolean not null default false,
  rating_scale text not null default '5' check (rating_scale in ('5','10','none')),
  status_labels jsonb not null default '{}' check (pg_column_size(status_labels) < 2000),
  created_at timestamptz not null default now()
);

create table if not exists public.chron_media (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  type text not null check (type in ('book','movie','tv','album','podcast','game','documentary','custom')),
  custom_type text not null default '' check (char_length(custom_type) <= 40),
  title text not null check (char_length(title) between 1 and 500),
  creator text not null default '' check (char_length(creator) <= 500),
  year int check (year between 0 and 3000),
  genres text[] not null default '{}' check (cardinality(genres) <= 30),
  cover_url text not null default '' check (cover_url = '' or (cover_url like 'https://%' and char_length(cover_url) <= 1000)),
  cover_image_id uuid,
  provider text check (char_length(provider) <= 32),
  external_id text check (char_length(external_id) <= 200),
  details jsonb not null default '{}' check (pg_column_size(details) < 40000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id),
  unique (user_id, provider, external_id)
);

create table if not exists public.chron_experiences (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  media_id uuid not null,
  status text not null default 'completed' check (status in ('want','current','completed','paused','abandoned')),
  status_note text not null default '' check (char_length(status_note) <= 1000),
  started_on date,
  finished_on date,
  rating int check (rating between 1 and 10),
  favorite boolean not null default false,
  is_repeat boolean not null default false,
  review text not null default '' check (char_length(review) <= 20000),
  review_public boolean not null default false,
  progress int check (progress between 0 and 1000000),
  progress_total int check (progress_total between 0 and 1000000),
  tags text[] not null default '{}' check (cardinality(tags) <= 30),
  version int not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id),
  -- Both columns, so nobody can attach their record to someone else's.
  foreign key (media_id, user_id) references public.chron_media (id, user_id) on delete cascade,
  constraint chron_dates_in_order check (finished_on is null or started_on is null or finished_on >= started_on)
);

create table if not exists public.chron_episodes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  experience_id uuid not null,
  season int not null check (season between 0 and 200),
  episode int not null check (episode between 0 and 10000),
  title text not null default '' check (char_length(title) <= 300),
  watched_on date,
  unique (experience_id, season, episode),
  foreign key (experience_id, user_id) references public.chron_experiences (id, user_id) on delete cascade
);

create table if not exists public.chron_reflections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  experience_id uuid not null,
  title text not null default '' check (char_length(title) <= 200),
  body_html text not null default '' check (char_length(body_html) <= 200000),
  body_text text not null default '' check (char_length(body_text) <= 200000),
  entry_date date not null,
  mood text not null default '' check (char_length(mood) <= 32),
  prompt text not null default '' check (char_length(prompt) <= 300),
  private_notes text not null default '' check (char_length(private_notes) <= 20000),
  quotes text[] not null default '{}' check (cardinality(quotes) <= 50),
  spoiler boolean not null default false,
  version int not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (experience_id, user_id) references public.chron_experiences (id, user_id) on delete cascade
);

create table if not exists public.chron_journal (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  title text not null default '' check (char_length(title) <= 200),
  body_html text not null default '' check (char_length(body_html) <= 200000),
  body_text text not null default '' check (char_length(body_text) <= 200000),
  entry_at timestamptz not null default now(),
  mood text not null default '' check (char_length(mood) <= 32),
  tags text[] not null default '{}' check (cardinality(tags) <= 30),
  media_ids uuid[] not null default '{}' check (cardinality(media_ids) <= 50),
  version int not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.chron_collections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  description text not null default '' check (char_length(description) <= 5000),
  cover_image_id uuid,
  is_public boolean not null default false,
  media_ids uuid[] not null default '{}' check (cardinality(media_ids) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists chron_media_user on public.chron_media (user_id);
create index if not exists chron_experiences_user on public.chron_experiences (user_id);
create index if not exists chron_reflections_user on public.chron_reflections (user_id);
create index if not exists chron_journal_user on public.chron_journal (user_id);
create index if not exists chron_collections_user on public.chron_collections (user_id);

-- Each edit moves the version on, so an out-of-date device cannot overwrite newer writing.
create or replace function public.chron_bump() returns trigger language plpgsql set search_path = '' as $$
begin
  new.version := old.version + 1;
  new.updated_at := now();
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['experiences','reflections','journal'] loop
    execute format('drop trigger if exists chron_bump on public.chron_%s', t);
    execute format('create trigger chron_bump before update on public.chron_%s for each row execute function public.chron_bump()', t);
  end loop;
  -- Signed-in people can only ever see and change their own rows. Signed-out people get nothing.
  foreach t in array array['profiles','media','experiences','episodes','reflections','journal','collections'] loop
    execute format('alter table public.chron_%s enable row level security', t);
    execute format('revoke all on public.chron_%s from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.chron_%s to authenticated', t);
    execute format('drop policy if exists chron_own on public.chron_%s', t);
    execute format('create policy chron_own on public.chron_%s for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);
  end loop;
end $$;

-- The only thing visible to others: what an owner switched on. Never reflections or journal.
create or replace function public.chron_public_profile(name text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'display_name', p.display_name, 'username', p.username, 'bio', p.bio,
    'collections', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'title', c.title, 'description', c.description, 'items', coalesce((
        select jsonb_agg(jsonb_build_object('id', m.id, 'type', m.type, 'custom_type', m.custom_type, 'title', m.title,
                 'creator', m.creator, 'year', m.year, 'cover', m.cover_url) order by i.n)
        from unnest(c.media_ids) with ordinality i(id, n)
        join public.chron_media m on m.id = i.id and m.user_id = p.user_id), '[]'::jsonb)) order by c.title)
      from public.chron_collections c where c.user_id = p.user_id and c.is_public), '[]'::jsonb),
    'reviews', coalesce((
      select jsonb_agg(jsonb_build_object('review', e.review, 'rating', e.rating, 'media',
        jsonb_build_object('id', m.id, 'type', m.type, 'custom_type', m.custom_type, 'title', m.title,
          'creator', m.creator, 'year', m.year, 'cover', m.cover_url)) order by e.created_at desc)
      from public.chron_experiences e join public.chron_media m on m.id = e.media_id
      where e.user_id = p.user_id and e.review_public and e.review <> ''), '[]'::jsonb))
  from public.chron_profiles p where p.username = name and p.is_public
$$;
revoke all on function public.chron_public_profile(text) from public;
grant execute on function public.chron_public_profile(text) to anon, authenticated;

-- "Delete my data" removes everything Chronicle holds. The login itself stays, because other apps share it.
create or replace function public.chron_delete_my_data() returns void
language sql security definer set search_path = '' as $$
  delete from public.chron_journal where user_id = auth.uid();
  delete from public.chron_collections where user_id = auth.uid();
  delete from public.chron_media where user_id = auth.uid();
  delete from public.chron_profiles where user_id = auth.uid();
$$;
revoke all on function public.chron_delete_my_data() from public, anon;
grant execute on function public.chron_delete_my_data() to authenticated;

-- Uploaded covers and avatars: a private bucket, one folder per person.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('chronicle-images', 'chronicle-images', false, 3145728, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;

drop policy if exists chron_images_own on storage.objects;
create policy chron_images_own on storage.objects for all to authenticated
  using (bucket_id = 'chronicle-images' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'chronicle-images' and (storage.foldername(name))[1] = (select auth.uid())::text);
