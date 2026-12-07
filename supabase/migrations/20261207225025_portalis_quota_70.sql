begin;

alter table public.portalis_periodes
  drop constraint portalis_periodes_utilise_check,
  add constraint portalis_periodes_utilise_check check (utilise between 0 and 70);

do $$
declare
  etat text := pg_get_functiondef('public.portalis_etat(uuid)'::regprocedure);
  reservation text := pg_get_functiondef('public.portalis_reserver(uuid,uuid,text)'::regprocedure);
begin
  if strpos(etat, '60-p.utilise') > 0 then
    execute replace(etat, '60-p.utilise', '70-p.utilise');
  elsif strpos(etat, '70-p.utilise') = 0 then
    raise exception 'solde_portalis_inattendu';
  end if;

  if strpos(reservation, 'p.utilise<60') > 0 then
    execute replace(reservation, 'p.utilise<60', 'p.utilise<70');
  elsif strpos(reservation, 'p.utilise<70') = 0 then
    raise exception 'reservation_portalis_inattendue';
  end if;
end $$;

commit;
