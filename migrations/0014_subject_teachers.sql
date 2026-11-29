create table if not exists subject_teachers (
  id text primary key,
  user_id text not null,
  subject_id text not null references subjects(id) on delete cascade,
  name text not null,
  position integer not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists subject_teachers_user_subject_idx on subject_teachers (user_id, subject_id);
create unique index if not exists subject_teachers_unique_name_idx on subject_teachers (subject_id, lower(name));

-- Backfill from the existing single default teacher.
insert into subject_teachers (id, user_id, subject_id, name, position)
select 'bf_' || id, user_id, id, trim(default_teacher), 0
from subjects
where default_teacher is not null and trim(default_teacher) <> ''
on conflict do nothing;
