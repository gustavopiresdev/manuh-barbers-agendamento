-- Semente com o esquema ANTERIOR à equipe autônoma.
-- Uso: node tests/db/postgres/run.cjs --semente-antes 20261018 tests/db/equipe_dados_antigos.sql tests/db/equipe_atualizacao.sql
update public.business_hours set closed = false, opens = '09:00', closes = '19:00';
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'dono@teste.com'), ('00000000-0000-0000-0000-0000000000b1', 'leo@teste.com'),
  ('00000000-0000-0000-0000-0000000000b2', 'rafa@teste.com'), ('00000000-0000-0000-0000-0000000000b3', 'bia@teste.com');
insert into public.barbers (id, name, active) values
  ('10000000-0000-0000-0000-0000000000b1', 'Leo', true), ('10000000-0000-0000-0000-0000000000b2', 'Rafa', true), ('10000000-0000-0000-0000-0000000000b3', 'Bia', true);
-- um banco antigo pode ter MAIS barbeiros com acesso do que o novo limite
insert into public.staff (user_id, role, barber_id, display_name) values
  ('00000000-0000-0000-0000-0000000000a1', 'dono', null, 'Dono'),
  ('00000000-0000-0000-0000-0000000000b1', 'barbeiro', '10000000-0000-0000-0000-0000000000b1', 'Leo'),
  ('00000000-0000-0000-0000-0000000000b2', 'barbeiro', '10000000-0000-0000-0000-0000000000b2', 'Rafa'),
  ('00000000-0000-0000-0000-0000000000b3', 'barbeiro', '10000000-0000-0000-0000-0000000000b3', 'Bia');
insert into public.services (id, name, price_cents, duration_min, active) values ('20000000-0000-0000-0000-000000000001', 'Corte', 4000, 30, true);
insert into public.barber_services values ('10000000-0000-0000-0000-0000000000b1', '20000000-0000-0000-0000-000000000001');
-- Leo tinha turno só na segunda (antes: atendia a semana toda pelo horário da loja)
insert into public.barber_hours (barber_id, weekday, starts, ends) values ('10000000-0000-0000-0000-0000000000b1', 1, '09:00', '12:00');
create table public.zz_foto as select (select count(*) from public.staff) staff, (select count(*) from public.barber_hours) turnos, (select count(*) from public.barbers) barbeiros;
select * from public.zz_foto;
