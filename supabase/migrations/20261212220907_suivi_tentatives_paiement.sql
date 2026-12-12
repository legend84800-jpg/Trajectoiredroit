create table public.tentatives_paiement (
    attempt_id text primary key,
    reprise_de text,
    cree_le timestamptz not null default now(),
    page text not null,
    emplacement text,
    produit_ids text[] not null check (cardinality(produit_ids) > 0),
    motif_refus_cadeau text check (motif_refus_cadeau in ('cadeau_ineligible', 'cadeau_indisponible', 'cadeau_reprise_invalide')),
    cadeau_ecarte boolean not null default false,
    test_interne boolean not null default false
);

alter table public.tentatives_paiement enable row level security;
revoke all on table public.tentatives_paiement from public, anon, authenticated, service_role;
grant select, insert on table public.tentatives_paiement to service_role;

create index tentatives_paiement_page_date
    on public.tentatives_paiement (page, cree_le)
    where not test_interne;
