-- Browser voice turns are stored in Tamil for the Tamil-speaking staff who review them. When the
-- caller (or the agent) spoke another language, `content` holds the Tamil translation and the
-- words actually spoken are kept in `original_content` as evidence.
alter table public.web_voice_turns
  add column original_content text check (original_content is null or length(original_content) between 1 and 4000),
  add column source_language text check (source_language is null or source_language ~ '^[a-z]{2,3}$|^unknown$'),
  add column translation_status text check (translation_status is null or translation_status in ('not_needed', 'translated', 'failed'));

comment on column public.web_voice_turns.content is 'Turn text in Tamil (translated when another language was spoken).';
comment on column public.web_voice_turns.original_content is 'Words actually spoken, when content is a translation.';
comment on column public.web_voice_turns.translation_status is 'not_needed (already Tamil), translated, or failed (content is the untranslated original).';
