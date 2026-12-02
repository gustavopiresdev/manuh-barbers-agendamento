-- Painel ao vivo: publica a tabela de agendamentos no Realtime do Supabase.
-- O Realtime respeita as regras de acesso (RLS): cada pessoa só recebe o que já pode ver.
-- Idempotente: pode rodar mais de uma vez sem erro.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'appointments'
  ) then
    alter publication supabase_realtime add table public.appointments;
  end if;
end $$;
