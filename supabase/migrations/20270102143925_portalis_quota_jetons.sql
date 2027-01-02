-- Les périodes précédentes gardent leur quota et leur unité.
create function public.portalis_quota_jetons(p_formule text)
returns integer language sql immutable strict security invoker set search_path='' as $$
  select case p_formule
    when 'portalis' then 2500000
    when 'classique' then 3500000
    when 'pro' then 5000000
  end
$$;

alter table public.portalis_periodes
  add column unite text not null default 'reponses',
  drop constraint portalis_periodes_quota_check,
  add constraint portalis_periodes_quota_check check (
    (unite='reponses' and quota in (60,70))
    or (unite='jetons' and quota=public.portalis_quota_jetons(formule))
  );

alter table public.portalis_demandes
  add column jetons_reserves integer check (jetons_reserves>0);

-- Une facture d'essai à zéro ne crée pas de période payée.
-- Le premier paiement après un essai peut être un subscription_cycle chez Stripe.
create or replace function public.portalis_crediter_periode(
  p_user uuid, p_subscription text, p_facture text, p_formule text, p_debut timestamptz, p_fin timestamptz
) returns void language plpgsql security invoker set search_path='' as $$
declare jetons integer;
begin
  perform 1 from public.abonnements
    where user_id=p_user and stripe_subscription_id=p_subscription and statut='actif' for update;
  if not found then return; end if;

  if p_debut >= timestamptz '2027-01-10 00:00:00 America/Bogota'
    or (p_debut >= timestamptz '2027-01-02 09:00:00 America/Bogota' and exists (
      select 1 from public.portalis_periodes
      where user_id=p_user and subscription_id=p_subscription and fin<=p_debut
    )) then
    jetons:=public.portalis_quota_jetons(p_formule);
  end if;

  insert into public.portalis_periodes(user_id,subscription_id,facture_id,formule,debut,fin,unite,quota)
  values(p_user,p_subscription,p_facture,p_formule,p_debut,p_fin,
    case when jetons is null then 'reponses' else 'jetons' end,coalesce(jetons,60))
  on conflict do nothing;
end $$;

-- Un changement de formule payé conserve le débit déjà enregistré et la date de fin.
create or replace function public.portalis_synchroniser(
  p_user uuid, p_customer text, p_subscription text, p_formule text, p_statut text,
  p_debut timestamptz, p_fin timestamptz, p_resilie boolean, p_creation bigint
) returns void language plpgsql security invoker set search_path='' as $$
declare precedente public.abonnements;
begin
  if p_formule not in ('portalis','classique','pro') or p_statut not in ('actif','annule','impaye') then
    raise exception 'configuration_invalide';
  end if;
  select * into precedente from public.abonnements where user_id=p_user for update;
  if found and precedente.stripe_creation>p_creation then return; end if;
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
    update public.portalis_periodes
      set formule=p_formule, quota=case when unite='jetons' then public.portalis_quota_jetons(p_formule) else quota end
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
end $$;

create or replace function public.portalis_echouer(p_user uuid, p_id uuid)
returns boolean language plpgsql security invoker set search_path='' as $$
declare d public.portalis_demandes;
begin
  perform 1 from public.abonnements where user_id=p_user for update;
  select * into d from public.portalis_demandes where id=p_id and user_id=p_user for update;
  if not found or d.statut<>'reservee' then return false; end if;
  if d.essai_id is not null then
    update public.portalis_essais set utilise=greatest(0,utilise-1) where user_id=d.essai_id;
  elsif d.recharge_id is null then
    update public.portalis_periodes set utilise=utilise-coalesce(d.jetons_reserves,1) where id=d.periode_id;
  else
    update public.portalis_recharges set restant=least(nombre,restant+1) where session_id=d.recharge_id;
  end if;
  update public.portalis_demandes set statut='echouee',termine_le=now() where id=d.id;
  return true;
end $$;

create or replace function public.portalis_etat(p_user uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare a public.abonnements; p public.portalis_periodes; extra integer; d record; e public.portalis_essais;
begin
  select * into a from public.abonnements where user_id=p_user for update;
  if not found then return jsonb_build_object('actif',false,'essaiPossible',true); end if;
  for d in select id from public.portalis_demandes where user_id=p_user and statut='reservee'
    and coalesce(relecture_expire_le,cree_le+interval '3 minutes')<now()
  loop perform public.portalis_echouer(p_user,d.id); end loop;
  select * into e from public.portalis_essais where user_id=p_user;
  if a.statut='essai' and e.subscription_id=a.stripe_subscription_id and e.debut<=now()
    and e.fin>now() and e.retracte_le is null then
    return jsonb_build_object('actif',true,'essai',true,'essaiPossible',false,'formule',e.formule,
      'statut','essai','unite','reponses','quota',5,'utilise',e.utilise,'restant',5-e.utilise,'recharges',0,
      'renouvellement',e.fin,'resilieFin',e.resilie_le is not null or a.resilie_fin);
  end if;
  select * into p from public.portalis_periodes where user_id=p_user and subscription_id=a.stripe_subscription_id
    and formule=a.formule and debut<=now() and fin>now() order by debut desc limit 1;
  select coalesce(sum(restant),0) into extra from public.portalis_recharges where user_id=p_user and formule=a.formule;
  return jsonb_build_object('actif',a.statut='actif' and p.id is not null and a.periode_fin>now(),
    'essai',false,'essaiPossible',e.user_id is null and a.stripe_subscription_id is null and a.statut='annule',
    'commandeEnCours',e.user_id is not null and e.subscription_id is null,
    'formule',a.formule,'statut',a.statut,'unite',p.unite,'quota',p.quota,'utilise',coalesce(p.utilise,0),
    'restant',coalesce(p.quota-p.utilise,0),'recharges',extra,
    'renouvellement',a.periode_fin,'resilieFin',a.resilie_fin);
end $$;

-- Une recharge achetée en réponses finance toujours une réponse entière.
create function public.portalis_debiter_recharge(p_user uuid, p_formule text)
returns text language sql security invoker set search_path='' as $$
  update public.portalis_recharges set restant=restant-1
    where session_id=(select session_id from public.portalis_recharges
      where user_id=p_user and formule=p_formule and restant>0
      order by cree_le,session_id limit 1 for update)
    returning session_id
$$;

create function public.portalis_reserver(p_user uuid, p_id uuid, p_empreinte text, p_jetons integer)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare a public.abonnements; p public.portalis_periodes; d public.portalis_demandes; s jsonb;
  recharge text; reserve integer;
begin
  s:=public.portalis_etat(p_user);
  select * into d from public.portalis_demandes where id=p_id;
  if found then
    if d.user_id<>p_user or d.empreinte<>p_empreinte then return jsonb_build_object('code','demande_invalide'); end if;
    if d.statut='terminee' and d.reponse is not null and d.termine_le>=now()-interval '24 hours' then
      return jsonb_build_object('code','deja_terminee','reponse',d.reponse);
    end if;
    return jsonb_build_object('code',case when d.statut='reservee' then 'en_cours' else 'demande_expiree' end);
  end if;
  if not coalesce((s->>'actif')::boolean,false) then return jsonb_build_object('code','abonnement_requis'); end if;
  select * into a from public.abonnements where user_id=p_user for update;
  if exists(select 1 from public.portalis_demandes where user_id=p_user and statut='reservee') then
    return jsonb_build_object('code','en_cours');
  end if;
  if (select count(*) from public.portalis_demandes where user_id=p_user and statut='echouee'
    and (erreur_code is null or erreur_code not in ('delai','quota_insuffisant')) and cree_le>now()-interval '1 hour')>=5 then
    return jsonb_build_object('code','pause_temporaire');
  end if;
  if (s->>'essai')::boolean then
    update public.portalis_essais set utilise=utilise+1
      where user_id=p_user and subscription_id=a.stripe_subscription_id and utilise<5
        and fin>clock_timestamp() and retracte_le is null;
    if not found then return jsonb_build_object('code','essai_epuise'); end if;
    insert into public.portalis_demandes(id,user_id,essai_id,empreinte,formule)
    values(p_id,p_user,p_user,p_empreinte,a.formule);
    return jsonb_build_object('code','reservee','formule',a.formule,'essai',true);
  end if;
  select * into p from public.portalis_periodes where user_id=p_user and subscription_id=a.stripe_subscription_id
    and formule=a.formule and debut<=now() and fin>now() order by debut desc limit 1 for update;
  if p.id is null then return jsonb_build_object('code','abonnement_requis'); end if;
  if p.utilise<p.quota then
    if p.unite='jetons' then
      if p_jetons<=0 then raise exception 'reservation_invalide'; end if;
      reserve:=least(p.quota-p.utilise,coalesce(p_jetons,p.quota));
    end if;
    update public.portalis_periodes set utilise=utilise+coalesce(reserve,1) where id=p.id;
  else
    recharge:=public.portalis_debiter_recharge(p_user,a.formule);
    if recharge is null then return jsonb_build_object('code','quota_epuise'); end if;
  end if;
  insert into public.portalis_demandes(id,user_id,periode_id,recharge_id,empreinte,formule,jetons_reserves)
  values(p_id,p_user,p.id,recharge,p_empreinte,a.formule,reserve);
  return jsonb_build_object('code','reservee','formule',a.formule,'unite',p.unite,
    'jetonsDisponibles',case when reserve is not null then p.quota-p.utilise end,
    'recharges',s->'recharges');
end $$;

-- L'ancienne signature reste disponible pour une requête lancée avant le déploiement.
create or replace function public.portalis_reserver(p_user uuid, p_id uuid, p_empreinte text)
returns jsonb language sql security invoker set search_path='' as $$
  select public.portalis_reserver(p_user,p_id,p_empreinte,null::integer)
$$;

create or replace function public.portalis_terminer(
  p_user uuid, p_id uuid, p_reponse text, p_entree integer, p_sortie integer
) returns boolean language plpgsql security invoker set search_path='' as $$
declare d public.portalis_demandes; p public.portalis_periodes; total bigint;
begin
  if p_reponse is null or char_length(p_reponse)<20 or char_length(p_reponse)>100000 then
    raise exception 'reponse_invalide';
  end if;
  perform 1 from public.abonnements where user_id=p_user for update;
  select * into d from public.portalis_demandes where id=p_id and user_id=p_user for update;
  if not found or d.statut<>'reservee' then return false; end if;
  if d.jetons_reserves is not null then
    total:=p_entree::bigint+p_sortie;
    if total is null or total<=0 or p_entree<0 or p_sortie<0 then
      perform public.portalis_echouer(p_user,p_id);
      return false;
    end if;
    select * into p from public.portalis_periodes where id=d.periode_id for update;
    if total>p.quota-p.utilise+d.jetons_reserves then
      -- La recharge couvre toute la réponse. Le solde mensuel reste disponible.
      d.recharge_id:=public.portalis_debiter_recharge(p_user,p.formule);
      if d.recharge_id is null then
        perform public.portalis_echouer(p_user,p_id);
        return false;
      end if;
      total:=0;
    end if;
    update public.portalis_periodes set utilise=utilise-d.jetons_reserves+total where id=p.id;
  end if;
  update public.portalis_demandes
    set statut='terminee',reponse=p_reponse,entree=p_entree,sortie=p_sortie,termine_le=now(),recharge_id=d.recharge_id
    where id=d.id;
  return true;
end $$;

revoke all on function public.portalis_quota_jetons(text), public.portalis_debiter_recharge(uuid,text),
  public.portalis_crediter_periode(uuid,text,text,text,timestamptz,timestamptz),
  public.portalis_synchroniser(uuid,text,text,text,text,timestamptz,timestamptz,boolean,bigint),
  public.portalis_etat(uuid), public.portalis_reserver(uuid,uuid,text), public.portalis_reserver(uuid,uuid,text,integer),
  public.portalis_echouer(uuid,uuid), public.portalis_terminer(uuid,uuid,text,integer,integer)
  from public, anon, authenticated;
grant execute on function public.portalis_quota_jetons(text), public.portalis_debiter_recharge(uuid,text),
  public.portalis_crediter_periode(uuid,text,text,text,timestamptz,timestamptz),
  public.portalis_synchroniser(uuid,text,text,text,text,timestamptz,timestamptz,boolean,bigint),
  public.portalis_etat(uuid), public.portalis_reserver(uuid,uuid,text), public.portalis_reserver(uuid,uuid,text,integer),
  public.portalis_echouer(uuid,uuid), public.portalis_terminer(uuid,uuid,text,integer,integer)
  to service_role;
