import { beforeAll, describe, expect, it } from "vitest";
import { anon, at, book, dayPlus, errCode, hasDb, makeUser, service, signIn } from "./helpers";

const d = describe.skipIf(!hasDb);

let svcCorte: string, svcBarba: string, svcInativo: string;
let bRafa: string, bLeo: string;
let ownerClient: Awaited<ReturnType<typeof signIn>>, leoClient: Awaited<ReturnType<typeof signIn>>;
const DAY = dayPlus(3);

d("banco Manuhbarbers — API real", () => {
  beforeAll(async () => {
    const s = service();
    // horário de teste: todos os dias 09:00–19:00 (os dados reais são definidos pelo dono)
    for (let w = 0; w < 7; w++) {
      const { error } = await s
        .from("business_hours")
        .update({ closed: false, opens: "09:00", closes: "19:00" })
        .eq("weekday", w);
      if (error) throw error;
    }
    const { data: sv } = await s.from("services").select("id,name").order("sort");
    svcCorte = sv!.find((x) => x.name === "Corte Masculino")!.id;
    svcBarba = sv!.find((x) => x.name === "Barba")!.id;
    svcInativo = sv!.find((x) => x.name === "Acabamento")!.id;
    await s
      .from("services")
      .update({ active: true, price_cents: 5000, duration_min: 30 })
      .eq("id", svcCorte);
    await s
      .from("services")
      .update({ active: true, price_cents: 3000, duration_min: 20 })
      .eq("id", svcBarba);
    const { data: br, error: be } = await s
      .from("barbers")
      .insert([
        { name: "Rafa Teste", sort: 1 },
        { name: "Léo Teste", sort: 2 },
      ])
      .select();
    if (be) throw be;
    bRafa = br![0].id;
    bLeo = br![1].id;
    await s.from("barber_services").insert([
      { barber_id: bRafa, service_id: svcCorte },
      { barber_id: bRafa, service_id: svcBarba },
      { barber_id: bLeo, service_id: svcCorte },
    ]);
    // Léo almoça das 12 às 13 (dois turnos)
    for (let w = 0; w < 7; w++) {
      await s.from("barber_hours").insert([
        { barber_id: bLeo, weekday: w, starts: "09:00", ends: "12:00" },
        { barber_id: bLeo, weekday: w, starts: "13:00", ends: "19:00" },
      ]);
    }
    const ownerId = await makeUser("dono@teste.local");
    const leoId = await makeUser("leo@teste.local");
    await makeUser("intruso@teste.local");
    const { error: se } = await s.from("staff").insert([
      { user_id: ownerId, role: "dono" },
      { user_id: leoId, role: "barbeiro", barber_id: bLeo },
    ]);
    if (se) throw se;
    ownerClient = await signIn("dono@teste.local");
    leoClient = await signIn("leo@teste.local");
  });

  describe("visitante (anon)", () => {
    it("não lê dados privados nem escreve direto", async () => {
      const c = anon();
      for (const t of [
        "appointments",
        "customers",
        "payments",
        "expenses",
        "audit_log",
        "staff",
        "time_blocks",
      ]) {
        const { error } = await c.from(t).select("*").limit(1);
        expect(error?.code, t).toBe("42501");
      }
      const { error: ins } = await c
        .from("appointments")
        .insert({ customer_id: crypto.randomUUID() });
      expect(ins).not.toBeNull();
      const { error: up } = await c.from("settings").update({ nome: "hack" }).eq("id", true);
      expect(up).not.toBeNull();
      const { data: st } = await c.from("settings").select("nome").single();
      expect(st!.nome).toBe("Manuhbarbers");
    });

    it("não executa funções da equipe", async () => {
      const c = anon();
      const { error } = await c.rpc("dashboard_stats", { p_from: DAY, p_to: DAY });
      expect(error).not.toBeNull();
      const { error: e2 } = await c.rpc("staff_set_status", {
        p_id: crypto.randomUUID(),
        p_status: "cancelado",
      });
      expect(e2).not.toBeNull();
    });

    it("vê só serviços ativos e horários dentro do expediente", async () => {
      const c = anon();
      const { data: sv } = await c.from("services").select("id");
      expect(sv!.map((x) => x.id)).not.toContain(svcInativo);
      const { data: slots, error } = await c.rpc("available_slots", {
        p_service: svcCorte,
        p_day: DAY,
        p_barber: bLeo,
      });
      expect(error).toBeNull();
      const times = slots!.map((x: { starts_at: string }) => new Date(x.starts_at).toISOString());
      expect(times[0]).toBe(at(DAY, "09:00"));
      expect(times).not.toContain(at(DAY, "11:45")); // 11:45 + 30min invade o almoço
      expect(times).not.toContain(at(DAY, "12:00"));
      expect(times).toContain(at(DAY, "13:00"));
      expect(times.at(-1)).toBe(at(DAY, "18:30"));
      const { data: days } = await c.rpc("available_days", { p_service: svcCorte });
      expect(days!.length).toBeGreaterThan(20);
    });
  });

  describe("reserva pelo site", () => {
    let token = "";
    it("reserva e devolve token de gestão", async () => {
      const { data, error } = await book(anon(), {
        p_service: svcCorte,
        p_starts_at: at(DAY, "10:00"),
        p_name: "João Cliente",
        p_phone: "(98) 99999-0001",
        p_barber: bRafa,
      });
      expect(error).toBeNull();
      expect(data.status).toBe("confirmado");
      expect(data.barber).toBe("Rafa Teste");
      expect(data.token).toMatch(/^[A-Za-z0-9_-]{32}$/);
      token = data.token;
    });

    it("impede o mesmo horário e sobreposição parcial", async () => {
      const r1 = await book(anon(), {
        p_service: svcCorte,
        p_starts_at: at(DAY, "10:00"),
        p_name: "Outro",
        p_phone: "98999990002",
        p_barber: bRafa,
      });
      expect(errCode(r1.error)).toBe("HORARIO_INDISPONIVEL");
      const r2 = await book(anon(), {
        p_service: svcBarba,
        p_starts_at: at(DAY, "10:15"),
        p_name: "Outro",
        p_phone: "98999990002",
        p_barber: bRafa,
      });
      expect(errCode(r2.error)).toBe("HORARIO_INDISPONIVEL");
      const { data: slots } = await anon().rpc("available_slots", {
        p_service: svcCorte,
        p_day: DAY,
        p_barber: bRafa,
      });
      const times = slots!.map((x: { starts_at: string }) => new Date(x.starts_at).toISOString());
      expect(times).not.toContain(at(DAY, "10:00"));
      expect(times).not.toContain(at(DAY, "09:45"));
      expect(times).toContain(at(DAY, "10:30"));
    });

    it("10 pedidos simultâneos para o mesmo horário: exatamente 1 vence", async () => {
      const reqs = Array.from({ length: 10 }, (_, i) =>
        book(anon(), {
          p_service: svcCorte,
          p_starts_at: at(DAY, "15:00"),
          p_name: `Corrida ${i}`,
          p_phone: `9899988${String(i).padStart(4, "0")}`,
          p_barber: bRafa,
        }),
      );
      const res = await Promise.all(reqs);
      const ok = res.filter((r) => !r.error);
      expect(ok).toHaveLength(1);
      for (const r of res.filter((r) => r.error))
        expect(errCode(r.error)).toBe("HORARIO_INDISPONIVEL");
    });

    it("'qualquer barbeiro' escolhe alguém livre e respeita quem faz o serviço", async () => {
      const { data, error } = await book(anon(), {
        p_service: svcBarba,
        p_starts_at: at(DAY, "16:00"),
        p_name: "Sem preferência",
        p_phone: "98999990010",
      });
      expect(error).toBeNull();
      expect(data.barber).toBe("Rafa Teste"); // Léo não faz barba
      const r = await book(anon(), {
        p_service: svcBarba,
        p_starts_at: at(DAY, "16:00"),
        p_name: "Sem preferência 2",
        p_phone: "98999990011",
      });
      expect(errCode(r.error)).toBe("HORARIO_INDISPONIVEL");
    });

    it("valida regras de horário e dados", async () => {
      const c = anon();
      const soon = new Date(Date.now() + 10 * 60000).toISOString();
      expect(
        errCode(
          (
            await book(c, {
              p_service: svcCorte,
              p_starts_at: soon,
              p_name: "A B",
              p_phone: "98999990020",
              p_barber: bRafa,
            })
          ).error,
        ),
      ).toBe("ANTECEDENCIA_MINIMA");
      expect(
        errCode(
          (
            await book(c, {
              p_service: svcCorte,
              p_starts_at: at(DAY, "07:00"),
              p_name: "A B",
              p_phone: "98999990020",
              p_barber: bRafa,
            })
          ).error,
        ),
      ).toBe("FORA_DO_EXPEDIENTE");
      expect(
        errCode(
          (
            await book(c, {
              p_service: svcCorte,
              p_starts_at: at(DAY, "18:45"),
              p_name: "A B",
              p_phone: "98999990020",
              p_barber: bRafa,
            })
          ).error,
        ),
      ).toBe("FORA_DO_EXPEDIENTE");
      expect(
        errCode(
          (
            await book(c, {
              p_service: svcCorte,
              p_starts_at: at(DAY, "12:00"),
              p_name: "A B",
              p_phone: "98999990020",
              p_barber: bLeo,
            })
          ).error,
        ),
      ).toBe("FORA_DO_EXPEDIENTE");
      expect(
        errCode(
          (
            await book(c, {
              p_service: svcBarba,
              p_starts_at: at(DAY, "09:00"),
              p_name: "A B",
              p_phone: "98999990020",
              p_barber: bLeo,
            })
          ).error,
        ),
      ).toBe("BARBEIRO_NAO_FAZ_SERVICO");
      expect(
        errCode(
          (
            await book(c, {
              p_service: svcInativo,
              p_starts_at: at(DAY, "09:00"),
              p_name: "A B",
              p_phone: "98999990020",
            })
          ).error,
        ),
      ).toBe("SERVICO_INDISPONIVEL");
      expect(
        errCode(
          (
            await book(c, {
              p_service: svcCorte,
              p_starts_at: at(dayPlus(60), "10:00"),
              p_name: "A B",
              p_phone: "98999990020",
              p_barber: bRafa,
            })
          ).error,
        ),
      ).toBe("FORA_DA_JANELA");
      expect(
        errCode(
          (
            await book(c, {
              p_service: svcCorte,
              p_starts_at: at(DAY, "11:00"),
              p_name: "A",
              p_phone: "98999990020",
              p_barber: bRafa,
            })
          ).error,
        ),
      ).toBe("NOME_INVALIDO");
      expect(
        errCode(
          (
            await book(c, {
              p_service: svcCorte,
              p_starts_at: at(DAY, "11:00"),
              p_name: "A B",
              p_phone: "123",
              p_barber: bRafa,
            })
          ).error,
        ),
      ).toBe("TELEFONE_INVALIDO");
    });

    it("bloqueio de agenda (folga/feriado) remove horários", async () => {
      const { error } = await ownerClient.from("time_blocks").insert({
        barber_id: null,
        kind: "feriado",
        starts_at: at(DAY, "17:00"),
        ends_at: at(DAY, "19:00"),
        note: "teste",
      });
      expect(error).toBeNull();
      const r = await book(anon(), {
        p_service: svcCorte,
        p_starts_at: at(DAY, "17:30"),
        p_name: "A B",
        p_phone: "98999990030",
        p_barber: bLeo,
      });
      expect(errCode(r.error)).toBe("HORARIO_BLOQUEADO");
    });

    it("limite de reservas ativas por telefone", async () => {
      const c = anon();
      expect(
        (
          await book(c, {
            p_service: svcCorte,
            p_starts_at: at(DAY, "09:00"),
            p_name: "Lim",
            p_phone: "98999990040",
            p_barber: bLeo,
          })
        ).error,
      ).toBeNull();
      expect(
        (
          await book(c, {
            p_service: svcCorte,
            p_starts_at: at(DAY, "09:30"),
            p_name: "Lim",
            p_phone: "98999990040",
            p_barber: bLeo,
          })
        ).error,
      ).toBeNull();
      expect(
        errCode(
          (
            await book(c, {
              p_service: svcCorte,
              p_starts_at: at(DAY, "10:00"),
              p_name: "Lim",
              p_phone: "98999990040",
              p_barber: bLeo,
            })
          ).error,
        ),
      ).toBe("LIMITE_RESERVAS");
    });

    it("limite de tentativas por IP", async () => {
      const c = anon("203.0.113.9");
      let last: string | null = null;
      for (let i = 0; i < 21; i++) {
        const r = await book(c, {
          p_service: svcCorte,
          p_starts_at: at(DAY, "07:00"),
          p_name: "Spam",
          p_phone: `9899977${String(i).padStart(4, "0")}`,
          p_barber: bRafa,
        });
        last = errCode(r.error);
      }
      expect(last).toBe("MUITAS_TENTATIVAS");
    });

    it("consulta, reagenda e cancela só com o token", async () => {
      const c = anon();
      const { error: e0 } = await c.rpc("get_booking", {
        p_token: "token-chutado-qualquer-000000000",
      });
      expect(errCode(e0)).toBe("RESERVA_NAO_ENCONTRADA");
      const { data: g } = await c.rpc("get_booking", { p_token: token });
      expect(g.service).toBe("Corte Masculino");
      expect(g.can_change).toBe(true);
      expect(g).not.toHaveProperty("phone");
      const bad = await c.rpc("reschedule_booking", {
        p_token: token,
        p_starts_at: at(DAY, "15:00"),
      });
      expect(errCode(bad.error)).toBe("HORARIO_INDISPONIVEL");
      const ok = await c.rpc("reschedule_booking", {
        p_token: token,
        p_starts_at: at(DAY, "11:00"),
      });
      expect(ok.error).toBeNull();
      expect(new Date(ok.data.starts_at).toISOString()).toBe(at(DAY, "11:00"));
      // horário antigo volta a ficar livre
      const { data: slots } = await c.rpc("available_slots", {
        p_service: svcCorte,
        p_day: DAY,
        p_barber: bRafa,
      });
      expect(
        slots!.map((x: { starts_at: string }) => new Date(x.starts_at).toISOString()),
      ).toContain(at(DAY, "10:00"));
      const can = await c.rpc("cancel_booking", { p_token: token, p_reason: "imprevisto" });
      expect(can.data.status).toBe("cancelado");
      expect(errCode((await c.rpc("cancel_booking", { p_token: token })).error)).toBe(
        "NAO_PODE_ALTERAR",
      );
    });
  });

  describe("equipe", () => {
    it("usuário logado sem papel não acessa nada", async () => {
      const c = await signIn("intruso@teste.local");
      const { data } = await c.from("appointments").select("id");
      expect(data).toEqual([]);
      const { error } = await c.rpc("dashboard_stats", { p_from: DAY, p_to: DAY });
      expect(errCode(error)).toBe("SEM_PERMISSAO");
      const { data: up } = await c.from("settings").update({ nome: "x" }).eq("id", true).select();
      expect(up).toEqual([]);
    });

    it("barbeiro vê só a própria agenda e não vê financeiro", async () => {
      const { data } = await leoClient.from("appointments").select("barber_id");
      expect(data!.length).toBeGreaterThan(0);
      expect(new Set(data!.map((x) => x.barber_id))).toEqual(new Set([bLeo]));
      const { data: pays } = await leoClient.from("payments").select("id");
      expect(pays).toEqual([]);
      const r = await leoClient.rpc("staff_create_appointment", {
        p_service: svcCorte,
        p_barber: bRafa,
        p_starts_at: at(DAY, "14:00"),
        p_name: "Cliente X",
        p_phone: "98999990050",
      });
      expect(errCode(r.error)).toBe("SEM_PERMISSAO");
      const { data: st } = await leoClient.rpc("dashboard_stats", { p_from: DAY, p_to: DAY });
      expect(st.financeiro).toBeNull();
      expect(st.por_barbeiro.map((x: { id: string }) => x.id)).toEqual([bLeo]);
      const { data: up } = await leoClient
        .from("services")
        .update({ price_cents: 1 })
        .eq("id", svcCorte)
        .select();
      expect(up).toEqual([]);
    });

    // 17h–19h está bloqueado por um teste anterior (feriado): encaixes da equipe usam p_force
    it("P0: barbeiro só vê e edita os próprios clientes; painel conta só o escopo dele", async () => {
      const rafaSo = await ownerClient.rpc("staff_create_appointment", {
        p_service: svcCorte,
        p_barber: bRafa,
        p_starts_at: at(DAY, "17:00"),
        p_name: "Só do Rafa P0",
        p_phone: "98999990150",
        p_force: true,
      });
      expect(rafaSo.error).toBeNull();
      const { data: alvo } = await ownerClient
        .from("customers")
        .select("id")
        .eq("phone", "5598999990150")
        .single();
      const { data: visto } = await leoClient.from("customers").select("id").eq("id", alvo!.id);
      expect(visto).toEqual([]);
      const { data: editado } = await leoClient
        .from("customers")
        .update({ notes: "invadido" })
        .eq("id", alvo!.id)
        .select();
      expect(editado).toEqual([]);
      const viaId = await leoClient.rpc("staff_create_appointment", {
        p_service: svcCorte,
        p_barber: bLeo,
        p_starts_at: at(DAY, "17:30"),
        p_customer: alvo!.id,
        p_force: true,
      });
      expect(errCode(viaId.error)).toBe("CLIENTE_INVALIDO");
      const novo = await leoClient
        .from("customers")
        .insert({ name: "Novo do Léo P0", phone: "5598999990151", email: null, notes: "" })
        .select()
        .single();
      expect(novo.error).toBeNull();
      const { count } = await leoClient
        .from("customers")
        .select("id", { count: "exact", head: true })
        .is("anonymized_at", null);
      const { data: st } = await leoClient.rpc("dashboard_stats", { p_from: DAY, p_to: DAY });
      expect(st.clientes_total).toBe(count);
      const { data: stDono } = await ownerClient.rpc("dashboard_stats", { p_from: DAY, p_to: DAY });
      const { count: total } = await service()
        .from("customers")
        .select("id", { count: "exact", head: true })
        .is("anonymized_at", null);
      expect(stDono.clientes_total).toBe(total);
    });

    it("P0: horário com pagamento não troca de barbeiro; sem pagamento troca", async () => {
      const id = (
        await ownerClient.rpc("staff_create_appointment", {
          p_service: svcCorte,
          p_barber: bRafa,
          p_starts_at: at(DAY, "18:00"),
          p_name: "Sinal P0",
          p_phone: "98999990152",
          p_force: true,
        })
      ).data as string;
      await ownerClient.rpc("owner_record_payment", {
        p_appointment: id,
        p_amount_cents: 1000,
        p_method: "pix",
      });
      const r = await ownerClient.rpc("staff_reschedule", {
        p_id: id,
        p_starts_at: at(DAY, "18:00"),
        p_barber: bLeo,
        p_force: true,
      });
      expect(errCode(r.error)).toBe("TEM_PAGAMENTO_TROCA_BARBEIRO");
      const { data: ap } = await ownerClient
        .from("appointments")
        .select("barber_id")
        .eq("id", id)
        .single();
      expect(ap!.barber_id).toBe(bRafa);
      const { data: pg } = await ownerClient
        .from("payments")
        .select("barber_id")
        .eq("appointment_id", id);
      expect(pg!.map((p) => p.barber_id)).toEqual([bRafa]);
    });

    it("remuneração: barbeiro vê só o próprio extrato e não executa operações do dono", async () => {
      const { data: st, error } = await leoClient.rpc("commission_statement", {
        p_from: DAY,
        p_to: DAY,
        p_barber: bRafa,
      });
      expect(error).toBeNull();
      expect(st.profissionais.map((x: { id: string }) => x.id)).toEqual([bLeo]);
      expect(st.alertas).toEqual([]);
      for (const [fn, args] of [
        [
          "owner_commission_rule_save",
          {
            p_barber: bLeo,
            p_service: null,
            p_kind: "percentual",
            p_percent_bp: 10000,
            p_fixed_cents: null,
            p_valid_from: DAY,
            p_note: "",
          },
        ],
        ["owner_commission_approve", { p_appointments: [] }],
        [
          "owner_payout_create",
          {
            p_barber: bLeo,
            p_amount_cents: 100,
            p_paid_on: DAY,
            p_period_from: null,
            p_period_to: null,
            p_reference: "",
            p_method: "pix",
            p_note: "",
            p_request_key: crypto.randomUUID(),
          },
        ],
      ] as const) {
        const r = await leoClient.rpc(fn, args);
        expect(errCode(r.error)).toBe("SEM_PERMISSAO");
      }
      const { error: e2 } = await anon().from("barbers").select("commission_pct");
      expect(e2).not.toBeNull();
      const { data: pub } = await anon().from("barbers").select("id, name");
      expect(pub!.length).toBeGreaterThan(0);
    });

    it("encaixe fora do expediente é permitido só para a equipe e nunca sobrepõe", async () => {
      const r = await ownerClient.rpc("staff_create_appointment", {
        p_service: svcCorte,
        p_barber: bRafa,
        p_starts_at: at(DAY, "19:30"),
        p_name: "Encaixe",
        p_phone: "98999990060",
        p_force: true,
      });
      expect(r.error).toBeNull();
      const r2 = await ownerClient.rpc("staff_create_appointment", {
        p_service: svcCorte,
        p_barber: bRafa,
        p_starts_at: at(DAY, "19:45"),
        p_name: "Encaixe 2",
        p_force: true,
      });
      expect(errCode(r2.error)).toBe("HORARIO_INDISPONIVEL");
      const r3 = await ownerClient.rpc("staff_create_appointment", {
        p_service: svcCorte,
        p_barber: bRafa,
        p_starts_at: at(DAY, "20:30"),
        p_name: "Sem força",
      });
      expect(errCode(r3.error)).toBe("FORA_DO_EXPEDIENTE");
    });

    it("financeiro: agendado não vira recebido; pagamento sim; pendente = concluído sem pagamento", async () => {
      const yesterday = dayPlus(-1);
      const a1 = (
        await ownerClient.rpc("staff_create_appointment", {
          p_service: svcCorte,
          p_barber: bRafa,
          p_starts_at: at(yesterday, "10:00"),
          p_name: "Pago",
          p_phone: "98999990070",
          p_force: true,
        })
      ).data as string;
      const a2 = (
        await ownerClient.rpc("staff_create_appointment", {
          p_service: svcCorte,
          p_barber: bRafa,
          p_starts_at: at(yesterday, "11:00"),
          p_name: "Devendo",
          p_phone: "98999990071",
          p_force: true,
        })
      ).data as string;
      expect(a1 && a2).toBeTruthy();
      expect(
        (await ownerClient.rpc("staff_set_status", { p_id: a1, p_status: "concluido" })).error,
      ).toBeNull();
      expect(
        (await ownerClient.rpc("staff_set_status", { p_id: a2, p_status: "concluido" })).error,
      ).toBeNull();
      const before = (
        await ownerClient.rpc("dashboard_stats", { p_from: yesterday, p_to: yesterday })
      ).data;
      expect(before.financeiro.recebido_cents).toBe(0);
      expect(before.financeiro.agendado_cents).toBe(10000);
      expect(before.financeiro.pendente_cents).toBe(10000);
      const p = await ownerClient.rpc("owner_record_payment", {
        p_appointment: a1,
        p_amount_cents: 5000,
        p_method: "pix",
        p_paid_at: at(yesterday, "10:40"),
      });
      expect(p.error).toBeNull();
      const after = (
        await ownerClient.rpc("dashboard_stats", { p_from: yesterday, p_to: yesterday })
      ).data;
      expect(after.financeiro.recebido_cents).toBe(5000);
      expect(after.financeiro.pendente_cents).toBe(5000);
      expect(after.financeiro.por_metodo).toEqual({ pix: 5000 });
      // estorno exige motivo e volta o valor a zero
      expect(
        errCode(
          (await ownerClient.rpc("owner_void_payment", { p_id: p.data, p_reason: "" })).error,
        ),
      ).toBe("MOTIVO_OBRIGATORIO");
      expect(
        (await ownerClient.rpc("owner_void_payment", { p_id: p.data, p_reason: "lançado errado" }))
          .error,
      ).toBeNull();
      const voided = (
        await ownerClient.rpc("dashboard_stats", { p_from: yesterday, p_to: yesterday })
      ).data;
      expect(voided.financeiro.recebido_cents).toBe(0);
    });

    it("não conclui atendimento futuro; reagenda validando; remove só cancelado", async () => {
      const id = (
        await ownerClient.rpc("staff_create_appointment", {
          p_service: svcCorte,
          p_barber: bLeo,
          p_starts_at: at(DAY, "14:00"),
          p_name: "Futuro",
          p_phone: "98999990080",
        })
      ).data as string;
      expect(
        errCode(
          (await ownerClient.rpc("staff_set_status", { p_id: id, p_status: "concluido" })).error,
        ),
      ).toBe("AINDA_NAO_ACONTECEU");
      expect(
        errCode(
          (await ownerClient.rpc("staff_reschedule", { p_id: id, p_starts_at: at(DAY, "12:15") }))
            .error,
        ),
      ).toBe("FORA_DO_EXPEDIENTE");
      expect(
        (await ownerClient.rpc("staff_reschedule", { p_id: id, p_starts_at: at(DAY, "14:30") }))
          .error,
      ).toBeNull();
      expect(errCode((await ownerClient.rpc("owner_delete_appointment", { p_id: id })).error)).toBe(
        "CANCELE_ANTES",
      );
      expect(errCode((await leoClient.rpc("owner_delete_appointment", { p_id: id })).error)).toBe(
        "SEM_PERMISSAO",
      );
      expect(
        (
          await leoClient.rpc("staff_set_status", {
            p_id: id,
            p_status: "cancelado",
            p_reason: "cliente pediu",
          })
        ).error,
      ).toBeNull();
      expect((await ownerClient.rpc("owner_delete_appointment", { p_id: id })).error).toBeNull();
    });

    it("dashboard calcula ocupação com dados reais", async () => {
      const { data } = await ownerClient.rpc("dashboard_stats", { p_from: DAY, p_to: DAY });
      expect(data.minutos_disponiveis).toBe(600 + 540 - 120 - 120); // Rafa 10h + Léo 9h, menos feriado 17–19 para os dois
      expect(data.ocupacao).toBeGreaterThan(0);
      expect(data.ocupacao).toBeLessThanOrEqual(1);
      expect(data.cancelamentos).toBeGreaterThanOrEqual(1);
    });

    it("LGPD: anonimiza cliente e invalida o link da reserva", async () => {
      const b = await book(anon(), {
        p_service: svcCorte,
        p_starts_at: at(DAY, "16:30"),
        p_name: "Maria Privada",
        p_phone: "98999990090",
        p_barber: bLeo,
      });
      const { data: cust } = await ownerClient
        .from("customers")
        .select("id")
        .eq("phone", "5598999990090")
        .single();
      expect(
        errCode((await ownerClient.rpc("owner_anonymize_customer", { p_id: cust!.id })).error),
      ).toBe("TEM_RESERVA_FUTURA");
      await anon().rpc("cancel_booking", { p_token: b.data.token });
      expect(
        (await leoClient.rpc("owner_anonymize_customer", { p_id: cust!.id })).error,
      ).not.toBeNull();
      expect(
        (await ownerClient.rpc("owner_anonymize_customer", { p_id: cust!.id })).error,
      ).toBeNull();
      const { data: after } = await ownerClient
        .from("customers")
        .select("name,phone")
        .eq("id", cust!.id)
        .single();
      expect(after).toEqual({ name: "Cliente anonimizado", phone: null });
      expect(errCode((await anon().rpc("get_booking", { p_token: b.data.token })).error)).toBe(
        "RESERVA_NAO_ENCONTRADA",
      );
    });

    it("trilha de auditoria registra operações e só o dono lê", async () => {
      const { data } = await ownerClient.from("audit_log").select("action").limit(500);
      const actions = new Set(data!.map((x) => x.action));
      for (const a of [
        "reserva_site",
        "cancelamento_cliente",
        "reagendamento_cliente",
        "pagamento",
        "estorno_pagamento",
        "remocao",
        "anonimizacao",
      ])
        expect(actions, a).toContain(a);
      const { data: leo } = await leoClient.from("audit_log").select("id");
      expect(leo).toEqual([]);
    });
  });

  // Equipe autônoma (migração 20261018000000_equipe.sql). Roda por último porque desativa/encerra acessos.
  describe("equipe autônoma", () => {
    it("limite de 2 colaboradores, permissões, horários e ciclo de vida no banco real", async () => {
      const s = service();
      const ownerId = (await ownerClient.auth.getUser()).data.user!.id;
      const leoId = (await leoClient.auth.getUser()).data.user!.id;

      const ov = await ownerClient.rpc("owner_team_overview");
      expect(ov.error).toBeNull();
      expect(ov.data.limite).toBe(2);
      expect(ov.data.usados).toBe(1);

      // colaborador não executa funções do proprietário nem as do servidor
      expect(errCode((await leoClient.rpc("owner_team_overview")).error)).toBe("SEM_PERMISSAO");
      expect(
        (await leoClient.rpc("team_user_by_email", { p_email: "x@teste.local" })).error,
      ).not.toBeNull();
      expect(
        (
          await ownerClient.rpc("team_create_member", {
            p_owner: ownerId,
            p_user: leoId,
            p_name: "X",
            p_bio: "",
            p_services: [],
            p_hours: [],
            p_perms: null,
          })
        ).error,
      ).not.toBeNull();

      // 2º colaborador (pelo mesmo caminho da Edge Function: service_role)
      const biaId = await makeUser("bia@teste.local");
      const cria = (user: string, nome: string) =>
        s.rpc("team_create_member", {
          p_owner: ownerId,
          p_user: user,
          p_name: nome,
          p_bio: "",
          p_services: [svcCorte],
          p_hours: [],
          p_perms: null,
        });
      const c1 = await cria(biaId, "Bia Teste");
      expect(c1.error).toBeNull();
      const biaBarber = c1.data.barber_id as string;
      expect((await ownerClient.rpc("owner_team_overview")).data.usados).toBe(2);

      // 3º: recusado na verificação e no banco
      expect(
        errCode(
          (await ownerClient.rpc("team_check_invite", { p_email: "caio@teste.local" })).error,
        ),
      ).toBe("LIMITE_EQUIPE");
      const caioId = await makeUser("caio@teste.local");
      // barrado pelo limite de colaboradores ou pelo limite de 3 profissionais na agenda
      expect(["LIMITE_EQUIPE", "LIMITE_PROFISSIONAIS"]).toContain(
        errCode((await cria(caioId, "Caio Teste")).error),
      );

      // horários só pela função: escrita direta recusada; turnos sobrepostos recusados
      const dir = await leoClient
        .from("barber_hours")
        .insert({ barber_id: bLeo, weekday: 1, starts: "07:00", ends: "08:00" });
      expect(dir.error).not.toBeNull();
      const sob = await leoClient.rpc("staff_set_hours", {
        p_barber: bLeo,
        p_rows: [
          { weekday: 1, starts: "09:00", ends: "12:00" },
          { weekday: 1, starts: "11:00", ends: "13:00" },
        ],
        p_confirm: false,
      });
      expect(errCode(sob.error)).toBe("TURNOS_SOBREPOSTOS");
      const outro = await leoClient.rpc("staff_set_hours", {
        p_barber: biaBarber,
        p_rows: [],
        p_confirm: true,
      });
      expect(outro.error).not.toBeNull();

      // perfil próprio
      const me = await leoClient.rpc("staff_my_profile");
      expect(me.error).toBeNull();
      expect(me.data.barber.id).toBe(bLeo);

      // permissão de ganhos desligada → extrato recusado; religada → volta
      expect(
        (
          await ownerClient.rpc("owner_team_set_perms", {
            p_user: leoId,
            p_perfil: null,
            p_horarios: null,
            p_ganhos: false,
          })
        ).error,
      ).toBeNull();
      const semGanhos = await leoClient.rpc("commission_statement", {
        p_from: DAY,
        p_to: DAY,
        p_barber: null,
      });
      expect(errCode(semGanhos.error)).toBe("SEM_PERMISSAO");
      await ownerClient.rpc("owner_team_set_perms", {
        p_user: leoId,
        p_perfil: null,
        p_horarios: null,
        p_ganhos: true,
      });

      // desativar corta o acesso mesmo com a sessão aberta; reativar devolve
      const bia = await signIn("bia@teste.local").catch(() => null);
      expect(
        (await ownerClient.rpc("owner_team_disable", { p_user: biaId, p_reason: "teste" })).error,
      ).toBeNull();
      if (bia) expect((await bia.rpc("staff_my_profile")).error).not.toBeNull();
      expect(
        errCode(
          (await ownerClient.rpc("owner_team_disable", { p_user: ownerId, p_reason: "x" })).error,
        ),
      ).toBe("NAO_REMOVA_A_SI");
      expect((await ownerClient.rpc("owner_team_enable", { p_user: biaId })).error).toBeNull();
      if (bia) expect((await bia.rpc("staff_my_profile")).error).toBeNull();

      // encerrar exige motivo, libera a vaga e preserva o histórico
      expect(
        errCode((await ownerClient.rpc("owner_team_end", { p_user: biaId, p_reason: "" })).error),
      ).toBe("MOTIVO_OBRIGATORIO");
      expect(
        (await ownerClient.rpc("owner_team_end", { p_user: biaId, p_reason: "saiu da equipe" }))
          .error,
      ).toBeNull();
      const fim = (await ownerClient.rpc("owner_team_overview")).data;
      expect(fim.usados).toBe(1);
      expect(fim.membros.find((m: { user_id: string }) => m.user_id === biaId).status).toBe(
        "encerrado",
      );
      const { data: bb } = await s
        .from("barbers")
        .select("id, active")
        .eq("id", biaBarber)
        .single();
      expect(bb).toEqual({ id: biaBarber, active: false });
    });
  });

  describe("WhatsApp oficial no banco", () => {
    it("configurações e reservas devolvem o número oficial", async () => {
      const { data } = await anon().from("settings").select("whatsapp").single();
      expect(data!.whatsapp).toBe("559885498879");
      const r = await book(anon(), {
        p_service: svcCorte,
        p_starts_at: at(DAY, "14:30"),
        p_name: "Wpp Oficial",
        p_phone: "98999991003",
        p_barber: bLeo,
      });
      expect(r.error).toBeNull();
      const { data: g } = await anon().rpc("get_booking", { p_token: r.data.token });
      expect(g.shop.whatsapp).toBe("559885498879");
      await anon().rpc("cancel_booking", { p_token: r.data.token });
    });
  });

  describe("fila de WhatsApp", () => {
    it("desligada por padrão: nenhuma mensagem é enfileirada", async () => {
      const r = await book(anon(), {
        p_service: svcCorte,
        p_starts_at: at(DAY, "13:00"),
        p_name: "Sem Aviso",
        p_phone: "98999991001",
        p_barber: bLeo,
      });
      expect(r.error).toBeNull();
      const { data } = await service().from("notifications").select("id");
      expect(data).toEqual([]);
    });

    it("ligada: confirmação e cancelamento entram na fila; só o dono vê; envio exige id do provedor", async () => {
      const s = service();
      await s.from("settings").update({ notif_whatsapp_confirmacao: true }).eq("id", true);
      const r = await book(anon(), {
        p_service: svcCorte,
        p_starts_at: at(DAY, "13:30"),
        p_name: "Com Aviso Silva",
        p_phone: "98999991002",
        p_barber: bLeo,
      });
      expect(r.error).toBeNull();
      await anon().rpc("cancel_booking", { p_token: r.data.token });
      const { data: q } = await s
        .from("notifications")
        .select("kind,status,to_phone,params")
        .order("created_at");
      expect(q!.map((x) => x.kind)).toEqual(["confirmacao", "cancelamento"]);
      expect(q![0]).toMatchObject({ status: "pendente", to_phone: "5598999991002" });
      expect(q![0]!.params).toMatchObject({
        nome: "Com",
        servico: "Corte Masculino",
        hora: "13:30",
      });
      expect((await ownerClient.from("notifications").select("id")).data!.length).toBe(2);
      expect((await leoClient.from("notifications").select("id")).data).toEqual([]);
      expect((await anon().rpc("notifications_claim", { p_limit: 5 })).error).not.toBeNull();
      expect((await ownerClient.rpc("notifications_claim", { p_limit: 5 })).error).not.toBeNull();
      const { data: claimed } = await s.rpc("notifications_claim", { p_limit: 5 });
      expect(claimed).toHaveLength(2);
      await s.rpc("notifications_result", {
        p_id: claimed[0].id,
        p_ok: true,
        p_provider_id: "wamid.teste",
        p_error: null,
      });
      await s.rpc("notifications_result", {
        p_id: claimed[1].id,
        p_ok: true,
        p_provider_id: "",
        p_error: null,
      });
      const { data: after } = await s.from("notifications").select("id,status,provider_message_id");
      const byId = Object.fromEntries(after!.map((x) => [x.id, x]));
      expect(byId[claimed[0].id]).toMatchObject({
        status: "enviado",
        provider_message_id: "wamid.teste",
      });
      expect(byId[claimed[1].id].status).toBe("pendente");
      await s.from("settings").update({ notif_whatsapp_confirmacao: false }).eq("id", true);
    });
  });
});
