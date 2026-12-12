-- Atomic adjustment of categories.doc.productCount (replaces a Firestore
-- transaction). Missing categories are ignored; the count never goes below 0.
create function public.adjust_category_count(p_id text, p_delta integer)
returns void
language sql
as $$
  update public.categories
     set doc = jsonb_set(
           doc, '{productCount}',
           to_jsonb(greatest(0, coalesce((doc->>'productCount')::integer, 0) + p_delta))
         ),
         updated_at = now()
   where id = p_id;
$$;

revoke all on function public.adjust_category_count(text, integer) from public, anon, authenticated;
grant execute on function public.adjust_category_count(text, integer) to service_role;
