alter table subject_submissions
  add column if not exists status text not null default 'submitted';

alter table subject_submissions
  add column if not exists due_on date;
