create table if not exists public.billing_entitlements (
  installation_id uuid primary key,
  customer_id text not null unique,
  active boolean not null,
  status text not null,
  cancel_at_period_end boolean not null default false,
  portal_url text,
  event_created bigint not null,
  final boolean not null default false,
  updated_at timestamptz not null
);

create table if not exists public.billing_events (
  event_id text primary key,
  processed_at timestamptz not null default now()
);

alter table public.billing_entitlements enable row level security;
alter table public.billing_events enable row level security;

revoke all on public.billing_entitlements from anon, authenticated;
revoke all on public.billing_events from anon, authenticated;
grant all on public.billing_entitlements to service_role;
grant all on public.billing_events to service_role;

create or replace function public.apply_pocketsflow_event(
  p_event jsonb,
  p_expected_subscription_id text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event_id text := p_event->>'id';
  v_event_type text := p_event->>'type';
  v_created bigint;
  v_customer_id text := coalesce(
    p_event->>'subscriptionCustomerId',
    p_event#>>'{subscription,customerId}'
  );
  v_installation_id uuid;
  v_previous public.billing_entitlements%rowtype;
  v_active boolean;
  v_status text;
  v_cancel_at_period_end boolean;
  v_portal_url text;
  v_final boolean := false;
  v_inserted integer;
begin
  if p_event is null
    or p_event->>'test' = 'true'
    or v_event_type not in (
      'customer.subscription.created',
      'customer.subscription.updated',
      'customer.subscription.pause',
      'customer.subscription.resumed',
      'customer.subscription.deleted'
    )
    or p_event#>>'{subscription,id}' is distinct from p_expected_subscription_id
    or v_customer_id is null
    or length(v_customer_id) > 256
    or v_customer_id !~ '^[A-Za-z0-9_-]+$'
    or v_event_id is null
    or v_event_id !~ '^[A-Za-z0-9_-]+$'
    or coalesce(p_event->>'created', '') !~ '^[0-9]{1,15}$'
  then
    return jsonb_build_object('ignored', true);
  end if;

  v_created := (p_event->>'created')::bigint;
  if v_created <= 0 then
    return jsonb_build_object('ignored', true);
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('billing:' || v_customer_id, 0)
  );

  select *
    into v_previous
    from public.billing_entitlements
   where customer_id = v_customer_id
   for update;

  if coalesce(p_event->>'clientReferenceId', '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then
    v_installation_id := (p_event->>'clientReferenceId')::uuid;
  elsif found then
    v_installation_id := v_previous.installation_id;
  else
    return jsonb_build_object('ignored', true);
  end if;

  if found and v_previous.installation_id <> v_installation_id then
    return jsonb_build_object('ignored', true);
  end if;

  if found and (
    v_previous.final
    or v_previous.event_created > v_created
  ) then
    insert into public.billing_events(event_id) values (v_event_id)
      on conflict do nothing;
    return jsonb_build_object('applied', false);
  end if;

  case v_event_type
    when 'customer.subscription.created', 'customer.subscription.updated' then
      if jsonb_typeof(p_event#>'{subscriptionCustomer,active}') is distinct from 'boolean' then
        return jsonb_build_object('ignored', true);
      end if;
      v_active := (p_event#>>'{subscriptionCustomer,active}')::boolean;
      v_status := coalesce(
        nullif(p_event#>>'{subscriptionCustomer,status}', ''),
        nullif(p_event->>'status', ''),
        case when v_active then 'active' else 'inactive' end
      );
    when 'customer.subscription.pause' then
      v_active := case when found then v_previous.active else true end;
      v_status := 'paused';
    when 'customer.subscription.resumed' then
      v_active := true;
      v_status := 'active';
    when 'customer.subscription.deleted' then
      v_active := false;
      v_status := 'canceled';
      v_final := true;
    else
      return jsonb_build_object('ignored', true);
  end case;

  if found
    and v_previous.event_created = v_created
    and v_active
    and not v_previous.active
  then
    insert into public.billing_events(event_id) values (v_event_id)
      on conflict do nothing;
    return jsonb_build_object('applied', false);
  end if;

  v_cancel_at_period_end :=
    coalesce(p_event#>>'{subscriptionCustomer,cancelAtPeriodEnd}', 'false') = 'true';
  v_portal_url := p_event->>'portalUrl';
  if v_portal_url is null or v_portal_url !~ '^https://[^/]+\.pocketsflow\.com(/|$)' then
    v_portal_url := case when found then v_previous.portal_url else null end;
  end if;

  insert into public.billing_events(event_id) values (v_event_id)
    on conflict do nothing;
  get diagnostics v_inserted = row_count;
  if v_inserted = 0 then
    return jsonb_build_object('applied', false);
  end if;

  insert into public.billing_entitlements (
    installation_id,
    customer_id,
    active,
    status,
    cancel_at_period_end,
    portal_url,
    event_created,
    final,
    updated_at
  ) values (
    v_installation_id,
    v_customer_id,
    v_active,
    v_status,
    v_cancel_at_period_end,
    v_portal_url,
    v_created,
    v_final,
    pg_catalog.to_timestamp(v_created)
  )
  on conflict (installation_id) do update set
    customer_id = excluded.customer_id,
    active = excluded.active,
    status = excluded.status,
    cancel_at_period_end = excluded.cancel_at_period_end,
    portal_url = excluded.portal_url,
    event_created = excluded.event_created,
    final = excluded.final,
    updated_at = excluded.updated_at;

  return jsonb_build_object('applied', true);
end;
$$;

revoke all on function public.apply_pocketsflow_event(jsonb, text) from public, anon, authenticated;
grant execute on function public.apply_pocketsflow_event(jsonb, text) to service_role;
