-- FindIt follow-up: public photo access, safe account deletion FK and recovery audit fields
begin;

-- The original reporter may be removed while the found listing remains public.
alter table public.items alter column user_id drop not null;
do $block$
declare
    existing_constraint text;
begin
    for existing_constraint in
        select conname
        from pg_constraint
        where conrelid = 'public.items'::regclass
          and confrelid = 'auth.users'::regclass
          and contype = 'f'
          and pg_get_constraintdef(oid) like 'FOREIGN KEY (user_id)%'
    loop
        execute format('alter table public.items drop constraint %I', existing_constraint);
    end loop;
end;
$block$;

alter table public.items
    add constraint items_user_id_fkey
    foreign key (user_id) references auth.users(id) on delete set null;

-- Anonymous item views need these fields to display recovery state and explain
-- why an item from a deleted account must be transferred to Security.
grant select (
    id, report_type, name, description, category, location,
    date_found, recovery_method, photo_url, status, created_at,
    security_received_at, recovered_at, owner_deleted_at
) on public.items to anon;

-- Support both new photo paths (<user-id>/<found>/<file>) and older found
-- photo paths already stored in items.photo_url.
create or replace function public.can_read_found_item_photo(object_name text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
    select exists (
        select 1
        from public.items i
        where i.photo_url = object_name
          and i.report_type = 'found'
    );
$$;

revoke all on function public.can_read_found_item_photo(text) from public;
grant execute on function public.can_read_found_item_photo(text) to anon, authenticated;

drop policy if exists "Public can view found item photos" on storage.objects;
create policy "Public can view found item photos"
on storage.objects for select to anon, authenticated
using (
    bucket_id = 'item-photos'
    and public.can_read_found_item_photo(name)
);

-- Apply a restrictive read rule as well, so any older broad Storage policy
-- cannot expose private lost-report photos to anonymous visitors.
drop policy if exists "Restrict item photo reads" on storage.objects;
create policy "Restrict item photo reads"
on storage.objects as restrictive for select to anon, authenticated
using (
    bucket_id <> 'item-photos'
    or public.can_read_found_item_photo(name)
    or (
        auth.uid() is not null
        and (storage.foldername(name))[1] = auth.uid()::text
    )
);

-- Security personnel may correct factual details after physically receiving an item.
create or replace function public.update_security_found_item(
    p_item_id uuid,
    p_name text,
    p_description text,
    p_category text,
    p_location text,
    p_date_found date
)
returns void
language plpgsql
security definer
set search_path = public
as $block$
begin
    if auth.uid() is null or not (
        public.has_findit_role('security') or public.has_findit_role('admin')
    ) then
        raise exception 'Only authorised Security Post personnel can update these details.';
    end if;

    if nullif(trim(p_name), '') is null or nullif(trim(p_location), '') is null then
        raise exception 'Item name and location are required.';
    end if;

    update public.items
    set name = trim(p_name),
        description = nullif(trim(coalesce(p_description, '')), ''),
        category = nullif(trim(coalesce(p_category, '')), ''),
        location = trim(p_location),
        date_found = p_date_found
    where id = p_item_id
      and report_type = 'found'
      and security_received_at is not null
      and status <> 'recovered';

    if not found then
        raise exception 'Active found item not found.';
    end if;
end;
$block$;

revoke all on function public.update_security_found_item(uuid, text, text, text, text, date) from public;
grant execute on function public.update_security_found_item(uuid, text, text, text, text, date) to authenticated;

-- Administrators may review claims when helping with an exceptional recovery.
drop policy if exists "Admins can view found item claims" on public.claims;
create policy "Admins can view found item claims"
on public.claims for select to authenticated
using (
    public.has_findit_role('admin')
    and exists (
        select 1 from public.items i
        where i.id = claims.item_id
          and i.report_type = 'found'
    )
);

notify pgrst, 'reload schema';
commit;
