-- Database UUIDs are internal. Preserve arbitrary legacy IDs and array positions.
do $$
declare t text;
begin
  foreach t in array array['people','groups','categories','items','group_order','category_order','collapsed_state','config'] loop
    execute format('alter table public.%I add column owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade', t);
    execute format('create index on public.%I(owner_id)', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select,insert,delete,update on public.%I to authenticated', t);
    execute format('create policy yw_owner on public.%I for all to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()))', t);
  end loop;
  foreach t in array array['people','groups','categories','items'] loop
    execute format('alter table public.%I add column local_id text not null, add column position_index integer not null, add unique(owner_id,local_id), add unique(owner_id,id)', t);
  end loop;
end $$;

alter table public.people add gallery_enabled boolean not null default false, add gallery_photos jsonb not null default '[]';
alter table public.groups add display_order double precision;
alter table public.categories add display_order double precision,
  add foreign key(owner_id,group_id) references public.groups(owner_id,id) on delete cascade;
alter table public.items add item_date date not null, add display_order double precision,
  add foreign key(owner_id,person_id) references public.people(owner_id,id) on delete cascade,
  add foreign key(owner_id,category_id) references public.categories(owner_id,id) on delete cascade;
alter table public.group_order add foreign key(owner_id,person_id) references public.people(owner_id,id) on delete cascade;
alter table public.category_order add foreign key(owner_id,person_id) references public.people(owner_id,id) on delete cascade,
  add foreign key(owner_id,group_id) references public.groups(owner_id,id) on delete cascade;
alter table public.collapsed_state add scope text not null, add local_id text not null,
  add constraint yw_scoped_id check (id = owner_id::text || ':' || scope || ':' || local_id);
alter table public.config add constraint yw_scoped_key check (starts_with(key,owner_id::text || ':'));

create function public.yw_save(payload jsonb, expected_revision text)
returns text language plpgsql security invoker set search_path = '' as $$
declare
  uid uuid := auth.uid();
  rev text := gen_random_uuid()::text;
  k text := uid::text || ':revision';
  field text;
begin
  if uid is null then raise exception 'login required'; end if;
  foreach field in array array['people','groups','categories','items'] loop
    if jsonb_typeof(payload->field) is distinct from 'array' then raise exception 'invalid payload'; end if;
  end loop;
  insert into public.config(key,value) values(k,'') on conflict do nothing;
  update public.config set value=rev where key=k and value=expected_revision;
  if not found then raise exception 'YW_CONFLICT'; end if;

  delete from public.items where owner_id=uid;
  delete from public.categories where owner_id=uid;
  delete from public.people where owner_id=uid;
  delete from public.groups where owner_id=uid;
  delete from public.collapsed_state where owner_id=uid;

  insert into public.people(local_id,position_index,name,home_photo_url,detail_photo_url,gallery_enabled,gallery_photos)
    select x->>'id',i,x->>'name',x->>'homePhotoUrl',x->>'detailPhotoUrl',(x->>'galleryEnabled')::boolean,x->'galleryPhotos'
    from jsonb_array_elements(payload->'people') with ordinality as a(x,i);
  insert into public.groups(local_id,position_index,name,display_order)
    select x->>'id',i,x->>'name',(x->>'order')::float8 from jsonb_array_elements(payload->'groups') with ordinality as a(x,i);
  insert into public.categories(local_id,position_index,name,group_id,display_order)
    select x->>'id',i,x->>'name',g.id,(x->>'order')::float8 from jsonb_array_elements(payload->'categories') with ordinality as a(x,i)
    join public.groups g on g.local_id=x->>'groupId';
  if (select count(*) from public.categories) <> jsonb_array_length(payload->'categories') then raise exception 'invalid group'; end if;
  insert into public.items(local_id,position_index,person_id,category_id,label,quantity,unit,item_date,is_gift,is_owned_now,photo_urls,display_order)
    select x->>'id',i,p.id,c.id,x->>'label',(x->>'quantity')::int,x->>'unit',(x->>'date')::date,
      (x->>'isGift')::boolean,(x->>'isOwnedNow')::boolean,x->'photoUrls',(x->>'order')::float8
    from jsonb_array_elements(payload->'items') with ordinality as a(x,i)
    join public.people p on p.local_id=x->>'personId' join public.categories c on c.local_id=x->>'categoryId';
  if (select count(*) from public.items) <> jsonb_array_length(payload->'items') then raise exception 'invalid item'; end if;
  insert into public.group_order(person_id,group_ids)
    select p.id,a.value from jsonb_each(payload->'groupOrderByPerson') a join public.people p on p.local_id=a.key;
  insert into public.category_order(person_id,group_id,category_ids)
    select p.id,g.id,b.value from jsonb_each(payload->'categoryOrderByPerson') a
    join public.people p on p.local_id=a.key cross join lateral jsonb_each(a.value) b join public.groups g on g.local_id=b.key;
  foreach field in array array['collapsedSettingsGroups','collapsedSubcategories'] loop
    insert into public.collapsed_state(id,scope,local_id,collapsed)
      select uid::text||':'||field||':'||a.key,field,a.key,a.value::boolean from jsonb_each(payload->field) a;
  end loop;
  return rev;
end $$;

create function public.yw_load() returns jsonb language sql stable security invoker set search_path = '' as $$
select jsonb_build_object(
  'revision',coalesce((select value from public.config where key=auth.uid()::text||':revision'),''),
  'data',jsonb_build_object(
    'people',coalesce((select jsonb_agg(jsonb_build_object('id',local_id,'name',name,'homePhotoUrl',home_photo_url,
      'detailPhotoUrl',detail_photo_url,'galleryEnabled',gallery_enabled,'galleryPhotos',gallery_photos) order by position_index) from public.people),'[]'),
    'groups',coalesce((select jsonb_agg(jsonb_build_object('id',local_id,'name',name,'order',display_order) order by position_index) from public.groups),'[]'),
    'categories',coalesce((select jsonb_agg(jsonb_build_object('id',c.local_id,'name',c.name,'groupId',g.local_id,'order',c.display_order)
      order by c.position_index) from public.categories c join public.groups g on g.id=c.group_id),'[]'),
    'items',coalesce((select jsonb_agg(jsonb_build_object('id',i.local_id,'personId',p.local_id,'categoryId',c.local_id,'label',i.label,
      'unit',i.unit,'quantity',i.quantity,'date',i.item_date,'order',i.display_order,'isGift',i.is_gift,'isOwnedNow',i.is_owned_now,
      'photoUrls',i.photo_urls) order by i.position_index) from public.items i join public.people p on p.id=i.person_id
      join public.categories c on c.id=i.category_id),'[]'),
    'groupOrderByPerson',coalesce((select jsonb_object_agg(p.local_id,o.group_ids) from public.group_order o join public.people p on p.id=o.person_id),'{}'),
    'categoryOrderByPerson',coalesce((select jsonb_object_agg(p.local_id,coalesce((select jsonb_object_agg(g.local_id,o.category_ids)
      from public.category_order o join public.groups g on g.id=o.group_id where o.person_id=p.id),'{}')) from public.people p),'{}'),
    'collapsedSubcategories',coalesce((select jsonb_object_agg(local_id,collapsed) from public.collapsed_state where scope='collapsedSubcategories'),'{}'),
    'collapsedSettingsGroups',coalesce((select jsonb_object_agg(local_id,collapsed) from public.collapsed_state where scope='collapsedSettingsGroups'),'{}')
  )
) $$;

revoke execute on function public.yw_save(jsonb,text), public.yw_load() from public, anon;
grant execute on function public.yw_save(jsonb,text), public.yw_load() to authenticated;
