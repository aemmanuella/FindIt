-- FindIt: direct Security Post intake
-- Security personnel can create found listings only after physically receiving
-- the item. These records are owned by the Security Post workflow, not a
-- student account, and are immediately eligible for public browsing/claims.

begin;

create or replace function public.security_add_found_item(
    p_name text,
    p_description text,
    p_category text,
    p_location text,
    p_date_found date,
    p_photo_url text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
    v_item_id uuid;
begin
    if auth.uid() is null or not (
        public.has_findit_role('security') or public.has_findit_role('admin')
    ) then
        raise exception 'Only authorised Security Post personnel can add an item.';
    end if;

    if nullif(trim(coalesce(p_name, '')), '') is null
       or nullif(trim(coalesce(p_description, '')), '') is null
       or nullif(trim(coalesce(p_category, '')), '') is null
       or nullif(trim(coalesce(p_location, '')), '') is null
       or p_date_found is null then
        raise exception 'Item name, description, category, location and date found are required.';
    end if;

    if p_date_found > current_date then
        raise exception 'Date found cannot be in the future.';
    end if;

    if char_length(trim(p_name)) > 120
       or char_length(trim(p_description)) > 2000
       or char_length(trim(p_location)) > 200 then
        raise exception 'One or more item details are too long.';
    end if;

    if p_photo_url is not null and (
        split_part(p_photo_url, '/', 1) <> auth.uid()::text
        or split_part(p_photo_url, '/', 2) <> 'found'
    ) then
        raise exception 'The item photo path is not valid for this Security Post account.';
    end if;

    insert into public.items (
        user_id,
        report_type,
        name,
        description,
        category,
        location,
        date_found,
        recovery_method,
        photo_url,
        status,
        security_received_at,
        security_received_by
    )
    values (
        null,
        'found',
        trim(p_name),
        trim(p_description),
        trim(p_category),
        trim(p_location),
        p_date_found,
        'security',
        p_photo_url,
        'available',
        now(),
        auth.uid()
    )
    returning id into v_item_id;

    return v_item_id;
end;
$$;

revoke all on function public.security_add_found_item(text, text, text, text, date, text) from public;
grant execute on function public.security_add_found_item(text, text, text, text, date, text) to authenticated;

notify pgrst, 'reload schema';
commit;
