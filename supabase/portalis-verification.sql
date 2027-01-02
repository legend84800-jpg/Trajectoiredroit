-- Vérification locale dans une transaction intégralement annulée.
begin;
insert into auth.users(id,email) values ('10000000-0000-4000-8000-000000000001','portalis-fixture@example.invalid');
do $$
declare u uuid:='10000000-0000-4000-8000-000000000001'; d uuid:='20000000-0000-4000-8000-000000000001'; s jsonb;
begin
  perform portalis_synchroniser(u,'cus_fixture','sub_fixture','portalis','actif',now()-interval '1 day',now()+interval '29 days',false,1);
  if (portalis_etat(u)->>'actif')::boolean then raise exception 'activation sans facture'; end if;
  perform portalis_crediter_periode(u,'sub_fixture','in_fixture','portalis','2026-12-17','2027-01-17');
  update portalis_periodes set debut=now()-interval '1 day',fin=now()+interval '29 days' where user_id=u;
  s:=portalis_reserver(u,d,'hash');
  if s->>'code'<>'reservee' then raise exception 'réservation'; end if;
  if portalis_reserver(u,'20000000-0000-4000-8000-000000000002','hash')->>'code'<>'en_cours' then raise exception 'concurrence'; end if;
  if (portalis_etat(u)->>'restant')::integer<>59 then raise exception 'compteur'; end if;
  if not portalis_echouer(u,d) then raise exception 'remboursement'; end if;
  if portalis_echouer(u,d) then raise exception 'double remboursement'; end if;
  if (portalis_etat(u)->>'restant')::integer<>60 then raise exception 'solde remboursé'; end if;
  perform portalis_crediter_periode(u,'sub_fixture','in_fixture','portalis',now()-interval '1 day',now()+interval '29 days');
  if (select count(*) from portalis_periodes where user_id=u)<>1 then raise exception 'facture dupliquée'; end if;
  d:='20000000-0000-4000-8000-000000000003';
  perform portalis_reserver(u,d,'hash');
  if not portalis_terminer(u,d,'Une réponse complète et suffisamment longue pour le test.',100,100) then raise exception 'fin'; end if;
  if portalis_reserver(u,d,'hash')->>'code'<>'deja_terminee' then raise exception 'rejeu'; end if;
  if portalis_echouer(u,d) then raise exception 'remboursement après réussite'; end if;
  if portalis_reserver(u,d,'autre')->>'code'<>'demande_invalide' then raise exception 'empreinte'; end if;
  update portalis_periodes set quota=70,utilise=60 where user_id=u;
  if (portalis_etat(u)->>'restant')::integer<>10 then raise exception 'ancienne période payée'; end if;
  update portalis_periodes set quota=60,utilise=59 where user_id=u;
  d:='20000000-0000-4000-8000-000000000006';
  if portalis_reserver(u,d,'hash')->>'code'<>'reservee' then raise exception 'dernière réponse incluse'; end if;
  if not portalis_terminer(u,d,'Une réponse complète et suffisamment longue pour le test.',100,100)
    then raise exception 'fin de la dernière réponse incluse'; end if;
  if portalis_reserver(u,'20000000-0000-4000-8000-000000000004','hash')->>'code'<>'quota_epuise' then raise exception 'dépassement'; end if;
  perform portalis_crediter_recharge(u,'cs_fixture','portalis',20);
  perform portalis_crediter_recharge(u,'cs_fixture','portalis',20);
  perform portalis_crediter_recharge(u,'cs_pro_fixture','pro',60);
  d:='20000000-0000-4000-8000-000000000005';
  perform portalis_reserver(u,d,'hash');
  if (portalis_etat(u)->>'recharges')::integer<>19 then raise exception 'recharge utilisée'; end if;
  perform portalis_echouer(u,d);
  if (portalis_etat(u)->>'recharges')::integer<>20 then raise exception 'recharge remboursée'; end if;
  update portalis_periodes set debut=now()-interval '1 month',fin=now() where user_id=u;
  update portalis_recharges set restant=7 where user_id=u and formule='portalis';
  perform portalis_synchroniser(u,'cus_fixture','sub_fixture','portalis','actif',now(),now()+interval '1 month',false,1);
  perform portalis_crediter_periode(u,'sub_fixture','in_fixture_2','portalis',now(),now()+interval '1 month');
  perform portalis_crediter_periode(u,'sub_fixture','in_fixture_2','portalis',now(),now()+interval '1 month');
  s:=portalis_etat(u);
  if s->>'unite'<>'jetons' or (s->>'restant')::integer<>2500000 or (s->>'recharges')::integer<>7 then
    raise exception 'renouvellement';
  end if;
  d:='20000000-0000-4000-8000-000000000007';
  perform portalis_reserver(u,d,'hash',160000);
  if (portalis_etat(u)->>'restant')::integer<>2340000 then raise exception 'réservation en jetons'; end if;
  if not portalis_echouer(u,d) or (portalis_etat(u)->>'restant')::integer<>2500000 then
    raise exception 'restitution des jetons';
  end if;
  d:='20000000-0000-4000-8000-000000000008';
  perform portalis_reserver(u,d,'hash',160000);
  if not portalis_terminer(u,d,'Une réponse complète et suffisamment longue pour le test.',100000,40000) then
    raise exception 'débit en jetons';
  end if;
  if portalis_reserver(u,d,'hash',160000)->>'code'<>'deja_terminee' then raise exception 'rejeu en jetons'; end if;
  if (portalis_etat(u)->>'restant')::integer<>2360000 then raise exception 'débit unique'; end if;
  perform portalis_synchroniser(u,'cus_fixture','sub_fixture','classique','actif',now(),now()+interval '1 month',true,1);
  s:=portalis_etat(u);
  if (s->>'restant')::integer<>3360000 or (s->>'recharges')::integer<>7 then raise exception 'passage à Expert'; end if;
  if not (portalis_etat(u)->>'actif')::boolean then raise exception 'résiliation immédiate'; end if;
  perform portalis_synchroniser(u,'cus_fixture','sub_ancien','portalis','annule',now()-interval '32 days',now()-interval '2 days',false,0);
  if not (portalis_etat(u)->>'actif')::boolean then raise exception 'événement ancien'; end if;
  if has_function_privilege('authenticated','public.portalis_reserver(uuid,uuid,text)','execute') then raise exception 'RPC publique'; end if;
  if has_function_privilege('authenticated','public.portalis_reserver(uuid,uuid,text,integer)','execute') then raise exception 'RPC publique'; end if;
  if has_table_privilege('anon','public.portalis_demandes','select') then raise exception 'données publiques'; end if;
end $$;
do $$
declare u uuid:='10000000-0000-4000-8000-000000000001';
  debut_test timestamptz; formule_test text; attendu integer; abonnement text;
begin
  foreach formule_test in array array['portalis','classique','pro'] loop
    attendu:=case formule_test when 'portalis' then 2500000 when 'classique' then 3500000 else 5000000 end;
    foreach debut_test in array array[timestamptz '2027-01-10 04:59:59+00',timestamptz '2027-01-10 05:00:00+00'] loop
      abonnement:='sub_'||formule_test||debut_test::text;
      perform portalis_synchroniser(u,'cus_fixture',abonnement,formule_test,'actif',debut_test,debut_test+interval '1 month',false,2);
      perform portalis_crediter_periode(u,abonnement,'in_'||abonnement,formule_test,debut_test,debut_test+interval '1 month');
      if not exists(select 1 from portalis_periodes where user_id=u and subscription_id=abonnement
        and quota=case when debut_test<timestamptz '2027-01-10 05:00:00+00' then 60 else attendu end
        and unite=case when debut_test<timestamptz '2027-01-10 05:00:00+00' then 'reponses' else 'jetons' end)
        then raise exception 'premier paiement à Bogotá'; end if;
    end loop;
  end loop;
end $$;
select 'quotas, factures, recharges, remboursements, rejeux, renouvellement et droits vérifiés' as resultat;
rollback;
