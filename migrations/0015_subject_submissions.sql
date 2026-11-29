create table if not exists subject_submissions (
  id text primary key,
  user_id text not null,
  subject_id text not null references subjects(id) on delete cascade,
  kind text not null,
  topic text not null,
  submitted_on date not null,
  notes text,
  created_at timestamptz not null default now()
);

create index if not exists subject_submissions_user_subject_idx
  on subject_submissions (user_id, subject_id, submitted_on desc, created_at desc);
