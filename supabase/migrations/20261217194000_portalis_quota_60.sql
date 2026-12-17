-- Les périodes déjà facturées conservent leurs droits jusqu'au renouvellement.
alter table public.portalis_periodes
  add column quota integer not null default 70 check (quota in (60,70)),
  drop constraint portalis_periodes_utilise_check;
alter table public.portalis_periodes
  alter column quota set default 60,
  add constraint portalis_periodes_utilise_check check (utilise between 0 and quota);

do $$
declare
  etat text := pg_get_functiondef('public.portalis_etat(uuid)'::regprocedure);
  reservation text := pg_get_functiondef('public.portalis_reserver(uuid,uuid,text)'::regprocedure);
begin
  if strpos(etat, '70-p.utilise')=0 or strpos(reservation, 'p.utilise<70')=0 then
    raise exception 'quota_portalis_inattendu';
  end if;
  execute replace(etat,'70-p.utilise','p.quota-p.utilise');
  execute replace(reservation,'p.utilise<70','p.utilise<p.quota');
end $$;
