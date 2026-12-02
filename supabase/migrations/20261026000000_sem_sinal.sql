-- Sem sinal antecipado (decisão do proprietário: não haverá pagamento online por enquanto).
--  * O sinal passa a ser 0% por padrão: a reserva não pede pagamento nem tem prazo de 30 min.
--  * Reservas ativas que ainda estavam esperando sinal deixam de ter prazo (não são canceladas).
--  * A estrutura de sinal continua no banco; para religar no futuro (com Stripe/Pix), basta
--    voltar settings.deposit_pct para o percentual desejado e reexibir o campo no painel.

alter table public.settings alter column deposit_pct set default 0;
update public.settings set deposit_pct = 0 where deposit_pct <> 0;

update public.appointments
   set payment_due_at = null, deposit_cents = 0
 where deposit_paid = false
   and payment_due_at is not null
   and status in ('pendente', 'confirmado');
