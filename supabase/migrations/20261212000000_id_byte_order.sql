-- Firestore orders document ids by their bytes. Postgres text uses the
-- database locale (en_US), which sorts 'a_c' before 'A1'. The app breaks
-- ordering ties by id, so ids must compare byte-wise to list the same way.
alter table public.categories            alter column id type text collate "C";
alter table public.brands                alter column id type text collate "C";
alter table public.attribute_definitions alter column id type text collate "C";
alter table public.compatibility_rules   alter column id type text collate "C";
alter table public.services              alter column id type text collate "C";
alter table public.products              alter column id type text collate "C";
alter table public.build_profiles        alter column id type text collate "C";
alter table public.settings              alter column id type text collate "C";
alter table public.quotes                alter column id type text collate "C";
