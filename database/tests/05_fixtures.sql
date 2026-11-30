-- Test-only fee amounts (the real seed ships none: each institution sets its own in fee_structures).
insert into public.fee_structures (program, fee_type, study_year, amount) values
  (null, 'college', null, 150000),
  (null, 'hostel',  null,  50000)
on conflict do nothing;
