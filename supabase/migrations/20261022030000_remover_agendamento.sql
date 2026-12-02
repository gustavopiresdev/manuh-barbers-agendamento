-- Remover agendamento direto (sem precisar cancelar antes), só pelo proprietário.
-- Use para quem marcou e não foi, ou para apagar um lançamento feito por engano.
--  * Continua bloqueado se houver pagamento registrado (estorne antes).
--  * Continua bloqueado se o atendimento já entrou em remuneração (commission_entries): apagar
--    quebraria o histórico de comissão. Nesse caso, use Cancelar ou Marcar falta.
--  * "Marcar falta" continua disponível e segue contando na taxa de faltas.
-- Permissões: a função já existe; create or replace mantém as permissões atuais.

create or replace function public.owner_delete_appointment(p_id uuid) returns void
language plpgsql volatile security definer set search_path = public, extensions as $$
declare a public.appointments;
begin
  perform app_private.require_owner();
  select * into a from public.appointments where id = p_id;
  if a.id is null then perform app_private.err('NAO_ENCONTRADO', 'Agendamento não encontrado.'); end if;
  if exists (select 1 from public.payments where appointment_id = p_id and voided_at is null) then
    perform app_private.err('TEM_PAGAMENTO', 'Há pagamento registrado. Estorne o pagamento antes.');
  end if;
  if exists (select 1 from public.commission_entries where appointment_id = p_id) then
    perform app_private.err('TEM_REMUNERACAO', 'Este atendimento já entrou na remuneração. Use Cancelar ou Marcar falta.');
  end if;
  delete from public.appointments where id = p_id;
  perform app_private.audit('remocao', 'appointment', p_id, json_build_object('inicio', a.starts_at, 'status', a.status)::jsonb);
end $$;
