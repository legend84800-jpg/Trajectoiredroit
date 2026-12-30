-- Un essai par compte, quel que soit le nombre de cartes ou de formules choisies.
-- La réservation précède la création de l'abonnement chez Stripe.
create table public.portalis_essais (
  user_id uuid primary key references auth.users(id) on delete cascade,
  session_id text not null unique,
  formule text not null check (formule in ('portalis','classique','pro')),
  prix integer not null check (prix > 0),
  nom text not null,
  email text not null,
  commande_le timestamptz not null default now(),
  subscription_id text unique,
  debut timestamptz,
  fin timestamptz,
  utilise integer not null default 0 check (utilise between 0 and 5),
  resilie_le timestamptz,
  retracte_le timestamptz,
  check ((subscription_id is null and debut is null and fin is null) or
    (subscription_id is not null and debut is not null and fin = debut + interval '192 hours'))
);

-- Les confirmations et les rappels peuvent être repris après un incident d'envoi.
create table public.portalis_courriels (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  subscription_id text not null,
  nature text not null check (nature in ('inscription','rappel','resiliation','retractation')),
  formule text not null,
  prix integer not null,
  nom text not null,
  email text not null,
  debut timestamptz not null,
  fin timestamptz not null,
  cree_le timestamptz not null default now(),
  envoyer_le timestamptz not null default now(),
  tentative_le timestamptz,
  envoye_le timestamptz,
  annule_le timestamptz,
  unique (subscription_id, nature)
);
create index portalis_courriels_attente on public.portalis_courriels(envoyer_le) where envoye_le is null and annule_le is null;
create index portalis_courriels_user_idx on public.portalis_courriels(user_id);
alter table public.portalis_essais enable row level security;
alter table public.portalis_courriels enable row level security;
revoke all on public.portalis_essais, public.portalis_courriels from public, anon, authenticated;
grant select, insert, update on public.portalis_essais, public.portalis_courriels to service_role;

alter table public.abonnements drop constraint abonnements_statut_check;
alter table public.abonnements add constraint abonnements_statut_check
  check (statut in ('actif','annule','impaye','essai'));
alter table public.portalis_demandes
  alter column periode_id drop not null,
  add column essai_id uuid references public.portalis_essais(user_id) on delete cascade,
  add constraint portalis_demandes_source check (
    (essai_id is null and periode_id is not null)
    or (essai_id = user_id and essai_id is not null and periode_id is null and recharge_id is null)
  );
create index portalis_demandes_essai_idx on public.portalis_demandes(essai_id) where essai_id is not null;

create or replace function public.portalis_engager_essai(
  p_user uuid, p_customer text, p_session text, p_formule text, p_prix integer, p_nom text, p_email text
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare a public.abonnements; e public.portalis_essais;
begin
  select * into a from public.abonnements where user_id=p_user for update;
  if not found or a.stripe_customer_id is distinct from p_customer then return null; end if;
  select * into e from public.portalis_essais where user_id=p_user;
  if found then
    if e.session_id<>p_session or e.formule<>p_formule or e.prix<>p_prix then return null; end if;
  else
    if a.stripe_subscription_id is not null or a.statut<>'annule' then return null; end if;
    insert into public.portalis_essais(user_id,session_id,formule,prix,nom,email)
    values(p_user,p_session,p_formule,p_prix,p_nom,p_email) returning * into e;
  end if;
  return jsonb_build_object('subscription',e.subscription_id,'commande',e.commande_le);
end $$;

create or replace function public.portalis_activer_essai(
  p_user uuid, p_customer text, p_session text, p_subscription text, p_formule text,
  p_debut timestamptz, p_fin timestamptz, p_creation bigint, p_resilie boolean
) returns boolean language plpgsql security invoker set search_path='' as $$
declare a public.abonnements; e public.portalis_essais;
begin
  select * into a from public.abonnements where user_id=p_user for update;
  if not found or a.stripe_customer_id is distinct from p_customer then return false; end if;
  select * into e from public.portalis_essais where user_id=p_user and session_id=p_session for update;
  if not found then return false; end if;
  if e.subscription_id is not null then
    if e.subscription_id<>p_subscription or e.debut<>p_debut or e.fin<>p_fin then return false; end if;
    if p_resilie and e.resilie_le is null then
      update public.portalis_essais set resilie_le=now() where user_id=p_user;
      update public.abonnements set resilie_fin=true
        where user_id=p_user and stripe_subscription_id=p_subscription and statut='essai';
    end if;
    return true;
  end if;
  if a.stripe_subscription_id is not null or e.formule<>p_formule or p_debut is null
    or p_fin is distinct from p_debut + interval '192 hours' then return false; end if;
  update public.portalis_essais set subscription_id=p_subscription, debut=p_debut, fin=p_fin,
    resilie_le=case when p_resilie then now() end
    where user_id=p_user;
  update public.abonnements set stripe_subscription_id=p_subscription, stripe_creation=p_creation,
    formule=p_formule, statut='essai', periode_debut=p_debut, periode_fin=p_fin, resilie_fin=p_resilie
    where user_id=p_user;
  insert into public.portalis_courriels(user_id,subscription_id,nature,formule,prix,nom,email,debut,fin,envoyer_le)
  values
    (p_user,p_subscription,'inscription',e.formule,e.prix,e.nom,e.email,p_debut,p_fin,now()),
    (p_user,p_subscription,'rappel',e.formule,e.prix,e.nom,e.email,p_debut,p_fin,p_fin-interval '168 hours');
  return true;
end $$;

create or replace function public.portalis_enregistrer_fin(
  p_user uuid, p_subscription text, p_nature text, p_nom text, p_email text, p_prix integer,
  p_debut timestamptz, p_fin timestamptz
) returns boolean language plpgsql security invoker set search_path='' as $$
declare a public.abonnements;
begin
  select * into a from public.abonnements where user_id=p_user for update;
  if not found or a.stripe_subscription_id is distinct from p_subscription
    or p_nature not in ('resiliation','retractation') then return false; end if;
  if p_nature='retractation' then
    update public.portalis_essais set retracte_le=coalesce(retracte_le,now())
      where user_id=p_user and subscription_id=p_subscription;
    update public.abonnements set statut='annule', resilie_fin=true, periode_fin=p_fin where user_id=p_user;
  else
    update public.portalis_essais set resilie_le=coalesce(resilie_le,now())
      where user_id=p_user and subscription_id=p_subscription and fin>now();
    update public.abonnements set resilie_fin=true where user_id=p_user;
  end if;
  insert into public.portalis_courriels(user_id,subscription_id,nature,formule,prix,nom,email,debut,fin)
  values(p_user,p_subscription,p_nature,a.formule,p_prix,p_nom,p_email,p_debut,p_fin)
  on conflict (subscription_id,nature) do nothing;
  return true;
end $$;

revoke all on function public.portalis_engager_essai(uuid,text,text,text,integer,text,text),
  public.portalis_activer_essai(uuid,text,text,text,text,timestamptz,timestamptz,bigint,boolean),
  public.portalis_enregistrer_fin(uuid,text,text,text,text,integer,timestamptz,timestamptz)
  from public, anon, authenticated;
grant execute on function public.portalis_engager_essai(uuid,text,text,text,integer,text,text),
  public.portalis_activer_essai(uuid,text,text,text,text,timestamptz,timestamptz,bigint,boolean),
  public.portalis_enregistrer_fin(uuid,text,text,text,text,integer,timestamptz,timestamptz)
  to service_role;

CREATE OR REPLACE FUNCTION public.portalis_synchroniser(p_user uuid, p_customer text, p_subscription text, p_formule text, p_statut text, p_debut timestamp with time zone, p_fin timestamp with time zone, p_resilie boolean, p_creation bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare precedente public.abonnements;
begin
  if p_formule not in ('portalis','classique','pro') or p_statut not in ('actif','annule','impaye') then raise exception 'configuration_invalide'; end if;
  select * into precedente from public.abonnements where user_id=p_user for update;
  if found and precedente.stripe_creation>p_creation then return; end if;
  -- Un événement ancien ne peut ni réactiver un contrat retiré ni écraser une commande en attente.
  if exists (select 1 from public.portalis_essais where user_id=p_user and subscription_id is null)
    or exists (select 1 from public.portalis_courriels where user_id=p_user and subscription_id=p_subscription and nature='retractation')
    then return; end if;
  if precedente.stripe_subscription_id=p_subscription and precedente.statut='essai'
    and p_statut='annule' and precedente.periode_fin>now() then
    update public.abonnements set resilie_fin=true where user_id=p_user;
    return;
  end if;
  if precedente.stripe_subscription_id=p_subscription and precedente.statut='annule' and p_statut<>'annule'
    and exists (select 1 from public.portalis_essais where user_id=p_user and subscription_id=p_subscription)
    then return; end if;
  if precedente.stripe_subscription_id=p_subscription and precedente.stripe_customer_id=p_customer
    and p_statut='actif' and precedente.periode_debut=p_debut and precedente.periode_fin=p_fin
    and array_position(array['portalis','classique','pro'],p_formule)>array_position(array['portalis','classique','pro'],precedente.formule) then
    update public.portalis_periodes set formule=p_formule
      where user_id=p_user and subscription_id=p_subscription and formule=precedente.formule and debut=p_debut and fin=p_fin;
    update public.portalis_recharges set formule=p_formule
      where user_id=p_user and formule=precedente.formule and restant>0;
  end if;
  insert into public.abonnements(user_id,stripe_customer_id,stripe_subscription_id,formule,statut,periode_debut,periode_fin,resilie_fin,stripe_creation)
  values(p_user,p_customer,p_subscription,p_formule,p_statut,p_debut,p_fin,p_resilie,p_creation)
  on conflict(user_id) do update set stripe_customer_id=excluded.stripe_customer_id,
    stripe_subscription_id=excluded.stripe_subscription_id, formule=excluded.formule, statut=excluded.statut,
    periode_debut=excluded.periode_debut, periode_fin=excluded.periode_fin,
    resilie_fin=excluded.resilie_fin, stripe_creation=excluded.stripe_creation
  where abonnements.stripe_creation <= excluded.stripe_creation;
end $function$;

CREATE OR REPLACE FUNCTION public.portalis_echouer(p_user uuid, p_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare d portalis_demandes;
begin
  perform 1 from abonnements where user_id=p_user for update;
  select * into d from portalis_demandes where id=p_id and user_id=p_user for update;
  if not found or d.statut <> 'reservee' then return false; end if;
  if d.essai_id is not null then
    update portalis_essais set utilise=greatest(0,utilise-1) where user_id=d.essai_id;
  elsif d.recharge_id is null then
    update portalis_periodes set utilise=greatest(0,utilise-1) where id=d.periode_id;
  else
    update portalis_recharges set restant=least(nombre,restant+1) where session_id=d.recharge_id;
  end if;
  update portalis_demandes set statut='echouee', termine_le=now() where id=d.id;
  return true;
end $function$;

CREATE OR REPLACE FUNCTION public.portalis_etat(p_user uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare a abonnements; p portalis_periodes; extra integer; d record; e portalis_essais;
begin
  select * into a from abonnements where user_id=p_user for update;
  if not found then return jsonb_build_object('actif',false,'essaiPossible',true); end if;
  for d in select id from portalis_demandes where user_id=p_user and statut='reservee' and coalesce(relecture_expire_le,cree_le+interval '3 minutes') < now()
  loop perform portalis_echouer(p_user,d.id); end loop;
  select * into e from portalis_essais where user_id=p_user;
  if a.statut='essai' and e.subscription_id=a.stripe_subscription_id and e.debut<=now()
    and e.fin>now() and e.retracte_le is null then
    return jsonb_build_object('actif',true,'essai',true,'essaiPossible',false,'formule',e.formule,
      'statut','essai','utilise',e.utilise,'restant',5-e.utilise,'recharges',0,
      'renouvellement',e.fin,'resilieFin',e.resilie_le is not null or a.resilie_fin);
  end if;
  select * into p from portalis_periodes where user_id=p_user and subscription_id=a.stripe_subscription_id and formule=a.formule and debut<=now() and fin>now() order by debut desc limit 1;
  select coalesce(sum(restant),0) into extra from portalis_recharges where user_id=p_user and formule=a.formule;
  return jsonb_build_object('actif',a.statut='actif' and p.id is not null and a.periode_fin>now(),
    'essai',false,'essaiPossible',e.user_id is null and a.stripe_subscription_id is null and a.statut='annule',
    'commandeEnCours',e.user_id is not null and e.subscription_id is null,
    'formule',a.formule,'statut',a.statut,'utilise',coalesce(p.utilise,0),
    'restant',case when p.id is null then 0 else p.quota-p.utilise end,'recharges',extra,
    'renouvellement',a.periode_fin,'resilieFin',a.resilie_fin);
end $function$;

CREATE OR REPLACE FUNCTION public.portalis_reserver(p_user uuid, p_id uuid, p_empreinte text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare a abonnements; p portalis_periodes; d portalis_demandes; r portalis_recharges; s jsonb;
begin
  s:=portalis_etat(p_user);
  select * into d from portalis_demandes where id=p_id;
  if found then
    if d.user_id<>p_user or d.empreinte<>p_empreinte then return jsonb_build_object('code','demande_invalide'); end if;
    if d.statut='terminee' and d.reponse is not null then return jsonb_build_object('code','deja_terminee','reponse',d.reponse); end if;
    return jsonb_build_object('code',case when d.statut='reservee' then 'en_cours' else 'demande_expiree' end);
  end if;
  if not coalesce((s->>'actif')::boolean,false) then return jsonb_build_object('code','abonnement_requis'); end if;
  select * into a from abonnements where user_id=p_user for update;
  if exists(select 1 from portalis_demandes where user_id=p_user and statut='reservee') then return jsonb_build_object('code','en_cours'); end if;
  if (select count(*) from portalis_demandes where user_id=p_user and statut='echouee'
    and erreur_code is distinct from 'delai' and cree_le>now()-interval '1 hour')>=5 then
    return jsonb_build_object('code','pause_temporaire');
  end if;
  if (s->>'essai')::boolean then
    update portalis_essais set utilise=utilise+1
      where user_id=p_user and subscription_id=a.stripe_subscription_id and utilise<5
        and fin>clock_timestamp() and retracte_le is null;
    if not found then return jsonb_build_object('code','essai_epuise'); end if;
    insert into portalis_demandes(id,user_id,essai_id,empreinte,formule)
    values(p_id,p_user,p_user,p_empreinte,a.formule);
    return jsonb_build_object('code','reservee','formule',a.formule,'essai',true);
  end if;
  select * into p from portalis_periodes where user_id=p_user and subscription_id=a.stripe_subscription_id and formule=a.formule and debut<=now() and fin>now() order by debut desc limit 1 for update;
  if p.id is null then return jsonb_build_object('code','abonnement_requis'); end if;
  if p.utilise<p.quota then
    update portalis_periodes set utilise=utilise+1 where id=p.id;
  else
    select * into r from portalis_recharges where user_id=p_user and formule=a.formule and restant>0 order by cree_le limit 1 for update;
    if not found then return jsonb_build_object('code','quota_epuise'); end if;
    update portalis_recharges set restant=restant-1 where session_id=r.session_id;
  end if;
  insert into portalis_demandes(id,user_id,periode_id,recharge_id,empreinte,formule)
  values(p_id,p_user,p.id,r.session_id,p_empreinte,a.formule);
  return jsonb_build_object('code','reservee','formule',a.formule);
end $function$;

CREATE OR REPLACE FUNCTION public.portalis_preparer_document(p_user uuid, p_id uuid, p_chemin text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare s jsonb;
begin
  if p_chemin <> p_user::text || '/' || p_id::text || '.pdf' then return false; end if;
  perform 1 from abonnements where user_id=p_user for update;
  s:=portalis_etat(p_user);
  if not coalesce((s->>'actif')::boolean,false)
    or ((s->>'essai')::boolean and (s->>'restant')::integer=0) then return false; end if;
  if (select count(*) from portalis_documents where user_id=p_user and cree_le>now()-interval '1 hour')>=15 then return false; end if;
  insert into portalis_documents(id,user_id,chemin) values(p_id,p_user,p_chemin);
  return true;
end $function$;

revoke all on function public.portalis_synchroniser(uuid,text,text,text,text,timestamptz,timestamptz,boolean,bigint),
  public.portalis_echouer(uuid,uuid), public.portalis_etat(uuid), public.portalis_reserver(uuid,uuid,text),
  public.portalis_preparer_document(uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.portalis_synchroniser(uuid,text,text,text,text,timestamptz,timestamptz,boolean,bigint),
  public.portalis_echouer(uuid,uuid), public.portalis_etat(uuid), public.portalis_reserver(uuid,uuid,text),
  public.portalis_preparer_document(uuid,uuid,text) to service_role;
