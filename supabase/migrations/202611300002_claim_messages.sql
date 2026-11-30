-- FindIt claim conversations and Security Post workflow
begin;

create table if not exists public.claim_messages (
    id uuid primary key default gen_random_uuid(),
    claim_id uuid not null references public.claims(id) on delete cascade,
    sender_id uuid not null references auth.users(id) on delete cascade,
    message text not null check (char_length(trim(message)) between 1 and 2000),
    created_at timestamptz not null default now()
);

create index if not exists claim_messages_thread_idx
on public.claim_messages(claim_id, created_at);

alter table public.claim_messages enable row level security;
revoke all on public.claims from anon;

drop policy if exists "Claim participants and security can read messages" on public.claim_messages;
create policy "Claim participants and security can read messages"
on public.claim_messages for select to authenticated
using (
    exists (
        select 1
        from public.claims c
        join public.items i on i.id = c.item_id
        where c.id = claim_messages.claim_id
          and (
              c.claimant_id = auth.uid()
              or (i.user_id = auth.uid() and i.recovery_method is distinct from 'security')
              or (
                  public.has_findit_role('security')
                  and i.report_type = 'found'
                  and i.recovery_method = 'security'
                  and i.security_received_at is not null
              )
              or (
                  public.has_findit_role('admin')
                  and i.report_type = 'found'
              )
          )
    )
);

drop policy if exists "Restrict claim message visibility" on public.claim_messages;
create policy "Restrict claim message visibility"
on public.claim_messages as restrictive for select to authenticated
using (
    exists (
        select 1
        from public.claims c
        join public.items i on i.id = c.item_id
        where c.id = claim_messages.claim_id
          and (
              c.claimant_id = auth.uid()
              or (i.user_id = auth.uid() and i.recovery_method is distinct from 'security')
              or (
                  public.has_findit_role('security')
                  and i.report_type = 'found'
                  and i.recovery_method = 'security'
                  and i.security_received_at is not null
              )
              or (
                  public.has_findit_role('admin')
                  and i.report_type = 'found'
              )
          )
    )
);

drop policy if exists "Claim participants and security can send messages" on public.claim_messages;
create policy "Claim participants and security can send messages"
on public.claim_messages for insert to authenticated
with check (
    sender_id = auth.uid()
    and exists (
        select 1
        from public.claims c
        join public.items i on i.id = c.item_id
        where c.id = claim_messages.claim_id
          and c.status = 'pending'
          and (
              c.claimant_id = auth.uid()
              or (i.user_id = auth.uid() and i.recovery_method is distinct from 'security')
              or (
                  public.has_findit_role('security')
                  and i.report_type = 'found'
                  and i.recovery_method = 'security'
                  and i.security_received_at is not null
              )
              or (
                  public.has_findit_role('admin')
                  and i.report_type = 'found'
              )
          )
    )
);

drop policy if exists "Restrict claim message inserts" on public.claim_messages;
create policy "Restrict claim message inserts"
on public.claim_messages as restrictive for insert to authenticated
with check (
    sender_id = auth.uid()
    and exists (
        select 1
        from public.claims c
        join public.items i on i.id = c.item_id
        where c.id = claim_messages.claim_id
          and c.status = 'pending'
          and (
              c.claimant_id = auth.uid()
              or (i.user_id = auth.uid() and i.recovery_method is distinct from 'security')
              or (
                  public.has_findit_role('security')
                  and i.report_type = 'found'
                  and i.recovery_method = 'security'
                  and i.security_received_at is not null
              )
              or (
                  public.has_findit_role('admin')
                  and i.report_type = 'found'
              )
          )
    )
);

-- Security staff record custody only after physically receiving the item.
-- This also lets them accept an item previously marked "With finder".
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
    set recovery_method = 'security',
        security_received_at = coalesce(security_received_at, now()),
        security_received_by = coalesce(security_received_by, auth.uid())
    where id = p_item_id
      and report_type = 'found'
      and status in ('available', 'claim-requested')
      and security_received_at is null;

    if not found then
        raise exception 'This item is not awaiting Security Post receipt.';
    end if;
end;
$$;

-- Account deletion keeps public found listings but removes the reporter identity.
alter table public.items alter column user_id drop not null;

-- Security can access only the found-item rows needed for its dashboard.
drop policy if exists "Security can view found items" on public.items;
create policy "Security can view found items"
on public.items for select to authenticated
using (
    public.has_findit_role('security')
    and report_type = 'found'
);

revoke all on table public.claim_messages from public, anon, authenticated;
grant select, insert on table public.claim_messages to authenticated;

revoke all on function public.security_receive_item(uuid) from public;
grant execute on function public.security_receive_item(uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
