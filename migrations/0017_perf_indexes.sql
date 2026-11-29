create index if not exists semesters_user_term_idx
  on semesters (user_id, term_id);

create index if not exists periods_semester_idx
  on periods (semester_id);
