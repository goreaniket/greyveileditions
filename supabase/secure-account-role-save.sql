begin;
create or replace function public.greyveil_set_account_role(target_user_id uuid, target_role text)
returns text language plpgsql security definer set search_path = '' as $$
declare saved_role text;
begin
  if not exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'super_admin') then
    raise exception 'Super Admin access required.' using errcode = '42501';
  end if;
  if target_user_id is null or target_user_id = auth.uid() then
    raise exception 'Select another existing account.' using errcode = '22023';
  end if;
  if target_role is null or target_role not in ('admin','reader') then
    raise exception 'Choose Admin or Customer.' using errcode = '22023';
  end if;
  update public.profiles p set role = target_role
  where p.id = target_user_id and p.role <> 'super_admin'
  returning p.role into saved_role;
  if not found then
    raise exception 'The account is unavailable or is a Super Admin.' using errcode = '42501';
  end if;
  return saved_role;
end;
$$;
revoke all on function public.greyveil_set_account_role(uuid,text) from public,anon,authenticated;
grant execute on function public.greyveil_set_account_role(uuid,text) to authenticated;
commit;
notify pgrst, 'reload schema';
