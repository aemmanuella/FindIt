-- FindIt feature and security migration
-- Run this entire file in Supabase SQL Editor before deploying the updated website.

begin;

alter table public.items enable row level security;
alter table public.claims enable row level security;

-- Anonymous visitors may read only the public fields of found listings.
-- Authenticated users keep their existing table-level access for owner workflows.
revoke all on public.items from anon;
revoke truncate, references, trigger on public.items from public, anon, authenticated;
grant select (
    id, report_type, name, description, category, location,
    date_found, recovery_method, photo_url, status, created_at,
    recovered_at
) on public.items to anon;

-- Keep found listings public while lost reports remain private to their owners.
drop policy if exists "Authenticated users can view items" on public.items;
drop policy if exists "Public can view found items" on public.items;
drop policy if exists "Owners can view their lost reports" on public.items;
create policy "Public can view found items"
on public.items for select to anon, authenticated
using (report_type = 'found');

create policy "Owners can view their lost reports"
on public.items for select to authenticated
using (report_type = 'lost' and user_id = auth.uid());

-- Restrict all SELECT policies together so an older permissive rule cannot
-- accidentally expose another user's private lost report.
drop policy if exists "Restrict private lost report visibility" on public.items;
create policy "Restrict private lost report visibility"
on public.items as restrictive for select to anon, authenticated
using (
    report_type = 'found'
    or (
        report_type = 'lost'
        and auth.uid() is not null
        and user_id = auth.uid()
    )
);

-- Remove broad row updates. Lost-report edits will go through a restricted RPC.
drop policy if exists "Users can update their own items" on public.items;
drop policy if exists "Users can edit their own lost reports" on public.items;
create policy "Users can delete their own lost reports"
on public.items for delete to authenticated
using (report_type = 'lost' and user_id = auth.uid());

grant delete on public.items to authenticated;

-- Restrictive policies prevent any older permissive rule from allowing a
-- user to delete a found listing or directly change item state.
drop policy if exists "Restrict deletion to own lost reports" on public.items;
create policy "Restrict deletion to own lost reports"
on public.items as restrictive for delete to authenticated
using (report_type = 'lost' and user_id = auth.uid());

drop policy if exists "Block direct item updates" on public.items;
create policy "Block direct item updates"
on public.items as restrictive for update to authenticated
using (false)
with check (false);

-- Roles are assigned manually by an administrator; public sign-up cannot assign roles.
create table if not exists public.user_roles (
    user_id uuid primary key references auth.users(id) on delete cascade,
    role text not null check (role in ('security', 'admin')),
    created_at timestamptz not null default now()
);
alter table public.user_roles enable row level security;
revoke all on public.user_roles from public, anon, authenticated;
drop policy if exists "Users can view their own FindIt role" on public.user_roles;
create policy "Users can view their own FindIt role"
on public.user_roles for select to authenticated
using (user_id = auth.uid());

grant select on public.user_roles to authenticated;

create or replace function public.has_findit_role(required_role text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
    select exists (
        select 1 from public.user_roles
        where user_id = auth.uid() and role = required_role
    );
$$;

revoke all on function public.has_findit_role(text) from public;
grant execute on function public.has_findit_role(text) to authenticated;

-- Additional custody and audit fields for items held by the Security Post.
alter table public.items
    add column if not exists security_received_at timestamptz,
    add column if not exists security_received_by uuid references auth.users(id) on delete set null,
    add column if not exists recovered_by uuid references auth.users(id) on delete set null,
    add column if not exists owner_deleted_at timestamptz;

-- Require every authenticated report to belong to the signed-in user.
drop policy if exists "Restrict item inserts to report owner" on public.items;
create policy "Restrict item inserts to report owner"
on public.items as restrictive for insert to authenticated
with check (
    user_id = auth.uid()
    and report_type in ('lost', 'found')
    and (
        report_type = 'lost'
        or recovery_method in ('finder', 'security')
    )
    and coalesce(status, 'available') = 'available'
    and security_received_at is null
    and security_received_by is null
    and recovered_at is null
    and recovered_by is null
    and owner_deleted_at is null
);


create index if not exists items_lost_owner_created_idx
on public.items(user_id, created_at desc)
where report_type = 'lost';

create index if not exists items_security_queue_idx
on public.items(status, security_received_at)
where report_type = 'found' and recovery_method = 'security';

-- Older found reports without a selected custody method are treated as finder-held.
update public.items
set recovery_method = 'finder'
where report_type = 'found' and recovery_method is null;

-- Security personnel may see pending claims for items physically in Security custody.
drop policy if exists "Security can view security item claims" on public.claims;
create policy "Security can view security item claims"
on public.claims for select to authenticated
using (
    public.has_findit_role('security')
    and exists (
        select 1 from public.items i
        where i.id = claims.item_id
          and i.report_type = 'found'
          and i.recovery_method = 'security'
    )
);

-- Claim rows are private to the claimant, finder (while finder-held),
-- authorised Security staff for received items, and administrators.
drop policy if exists "Restrict claim visibility to participants" on public.claims;
create policy "Restrict claim visibility to participants"
on public.claims as restrictive for select to authenticated
using (
    claims.claimant_id = auth.uid()
    or exists (
        select 1 from public.items i
        where i.id = claims.item_id
          and i.report_type = 'found'
          and i.user_id = auth.uid()
          and i.recovery_method is distinct from 'security'
    )
    or (
        public.has_findit_role('security')
        and exists (
            select 1 from public.items i
            where i.id = claims.item_id
              and i.report_type = 'found'
              and i.recovery_method = 'security'
              and i.security_received_at is not null
        )
    )
    or (
        public.has_findit_role('admin')
        and exists (
            select 1 from public.items i
            where i.id = claims.item_id
              and i.report_type = 'found'
        )
    )
);

revoke all on public.claims from public, anon;
revoke insert, update, delete, truncate, references, trigger on public.claims from authenticated;
grant select on public.claims to authenticated;

-- Restrict editing to the fields that belong to a user's own lost report.
create or replace function public.update_own_lost_report(
    p_item_id uuid,
    p_name text,
    p_description text,
    p_category text,
    p_location text,
    p_date_lost date,
    p_photo_url text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
    if auth.uid() is null then
        raise exception 'You must be signed in.';
    end if;

    if nullif(trim(p_name), '') is null or nullif(trim(p_location), '') is null then
        raise exception 'Item name and last-seen location are required.';
    end if;

    update public.items
    set name = trim(p_name),
        description = nullif(trim(coalesce(p_description, '')), ''),
        category = nullif(trim(coalesce(p_category, '')), ''),
        location = trim(p_location),
        date_lost = p_date_lost,
        photo_url = p_photo_url
    where id = p_item_id
      and user_id = auth.uid()
      and report_type = 'lost';

    if not found then
        raise exception 'Lost report not found or you do not have permission to edit it.';
    end if;
end;
$$;

-- Claim submission. Security-held items can only be claimed after staff record receipt.
create or replace function public.submit_item_claim(p_item_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
    v_item public.items%rowtype;
    v_claim_id uuid;
begin
    if auth.uid() is null then
        raise exception 'You must be signed in to claim an item.';
    end if;

    select * into v_item
    from public.items
    where id = p_item_id
    for update;

    if not found or v_item.report_type <> 'found' then
        raise exception 'This found item could not be found.';
    end if;

    if v_item.user_id = auth.uid() then
        raise exception 'You cannot claim an item you reported.';
    end if;

    if v_item.status <> 'available' then
        raise exception 'This item is no longer available to claim.';
    end if;

    if v_item.recovery_method is null or v_item.recovery_method not in ('finder', 'security') then
        raise exception 'The item recovery location has not been confirmed.';
    end if;

    if v_item.recovery_method = 'security' and v_item.security_received_at is null then
        raise exception 'The Security Post has not recorded receiving this item yet.';
    end if;

    if v_item.owner_deleted_at is not null and v_item.security_received_at is null then
        raise exception 'This item is being transferred to the Security Post before it can be claimed.';
    end if;

    insert into public.claims (item_id, claimant_id, status)
    values (p_item_id, auth.uid(), 'pending')
    returning id into v_claim_id;

    update public.items
    set status = 'claim-requested'
    where id = p_item_id;

    return v_claim_id;
end;
$$;

-- Finder-held handovers are confirmed by the original listing owner.
create or replace function public.confirm_item_handover(p_claim_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
    v_item_id uuid;
begin
    if auth.uid() is null then
        raise exception 'You must be signed in.';
    end if;

    select c.item_id into v_item_id
    from public.claims c
    join public.items i on i.id = c.item_id
    where c.id = p_claim_id
      and c.status = 'pending'
      and i.user_id = auth.uid()
      and i.report_type = 'found'
      and i.recovery_method = 'finder'
      and i.status = 'claim-requested'
    for update of c, i;

    if v_item_id is null then
        raise exception 'Pending finder handover not found or you are not the listing owner.';
    end if;

    update public.claims set status = 'completed' where id = p_claim_id;
    update public.items
    set status = 'recovered',
        recovered_at = now(),
        recovered_by = auth.uid()
    where id = v_item_id;
end;
$$;

-- Security staff records physical receipt of an item deposited at the post.
create or replace function public.security_receive_item(p_item_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
    if auth.uid() is null or not (
        public.has_findit_role('security') or public.has_findit_role('admin')
    ) then
        raise exception 'Only Security Post personnel can record receipt.';
    end if;

    update public.items
    set security_received_at = coalesce(security_received_at, now()),
        security_received_by = coalesce(security_received_by, auth.uid())
    where id = p_item_id
      and report_type = 'found'
      and recovery_method = 'security'
      and status in ('available', 'claim-requested');

    if not found then
        raise exception 'This item is not awaiting Security Post receipt.';
    end if;
end;
$$;

-- Security staff mark the item collected after verifying the owner in person.
create or replace function public.confirm_security_collection(p_claim_id uuid)
returns void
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
        raise exception 'Only Security Post personnel can record collection.';
    end if;

    select c.item_id into v_item_id
    from public.claims c
    join public.items i on i.id = c.item_id
    where c.id = p_claim_id
      and c.status = 'pending'
      and i.report_type = 'found'
      and i.recovery_method = 'security'
      and i.security_received_at is not null
      and i.status = 'claim-requested'
    for update of c, i;

    if v_item_id is null then
        raise exception 'No valid pending Security Post collection was found.';
    end if;

    update public.claims set status = 'completed' where id = p_claim_id;
    update public.items
    set status = 'recovered',
        recovered_at = now(),
        recovered_by = auth.uid()
    where id = v_item_id;
end;
$$;

-- Owner or administrator can reverse an accidental recovery.
-- If a completed claim exists, it is restored to pending so another person
-- cannot claim the same item while the original handover is being corrected.
create or replace function public.reverse_item_recovery(p_item_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
    v_item public.items%rowtype;
    v_claim_id uuid;
begin
    if auth.uid() is null then
        raise exception 'You must be signed in.';
    end if;

    select * into v_item
    from public.items
    where id = p_item_id and report_type = 'found'
    for update;

    if not found or v_item.status <> 'recovered' then
        raise exception 'Recovered item not found.';
    end if;

    if coalesce(v_item.user_id <> auth.uid(), true) and not public.has_findit_role('admin') then
        raise exception 'Only the listing owner or an administrator can reverse recovery.';
    end if;

    select id into v_claim_id
    from public.claims
    where item_id = p_item_id and status = 'completed'
    order by created_at desc
    limit 1
    for update;

    if v_claim_id is not null then
        update public.claims set status = 'pending' where id = v_claim_id;
        update public.items
        set status = 'claim-requested',
            recovered_at = null,
            recovered_by = null
        where id = p_item_id;
    else
        update public.items
        set status = 'available',
            recovered_at = null,
            recovered_by = null
        where id = p_item_id;
    end if;
end;
$$;

-- Keep the bucket private: it also stores photos attached to private lost reports.
-- New found-item uploads use <user-id>/found/<filename>; anonymous users may
-- read only those objects. Authenticated users retain the existing read policy.
drop policy if exists "Public can view found item photos" on storage.objects;
create policy "Public can view found item photos"
on storage.objects for select to anon
using (
    bucket_id = 'item-photos'
    and (storage.foldername(name))[2] = 'found'
);

revoke all on function public.update_own_lost_report(uuid, text, text, text, text, date, text) from public;
revoke all on function public.submit_item_claim(uuid) from public;
revoke all on function public.confirm_item_handover(uuid) from public;
revoke all on function public.security_receive_item(uuid) from public;
revoke all on function public.confirm_security_collection(uuid) from public;
revoke all on function public.reverse_item_recovery(uuid) from public;

grant execute on function public.update_own_lost_report(uuid, text, text, text, text, date, text) to authenticated;
grant execute on function public.submit_item_claim(uuid) to authenticated;
grant execute on function public.confirm_item_handover(uuid) to authenticated;
grant execute on function public.security_receive_item(uuid) to authenticated;
grant execute on function public.confirm_security_collection(uuid) to authenticated;
grant execute on function public.reverse_item_recovery(uuid) to authenticated;

notify pgrst, 'reload schema';
commit;

-- To assign a Security Post account after that person has signed up:
-- insert into public.user_roles (user_id, role)
-- values ('AUTH-USER-UUID-HERE', 'security');
--
-- To assign an administrator:
-- insert into public.user_roles (user_id, role)
-- values ('AUTH-USER-UUID-HERE', 'admin');
