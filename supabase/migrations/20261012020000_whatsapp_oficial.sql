-- WhatsApp oficial da barbearia: +55 98 8549-8879 (wa.me/559885498879).
-- O site usa o número de src/config/barbearia.ts; aqui o banco fica coerente com ele
-- (o valor é devolvido em get_booking e aparece no painel como somente leitura).
alter table public.settings alter column whatsapp set default '559885498879';
update public.settings set whatsapp = '559885498879' where whatsapp is distinct from '559885498879';
