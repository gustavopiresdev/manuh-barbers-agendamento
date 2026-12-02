import { useQuery } from "@tanstack/react-query";
import * as api from "./api";
import { isConfigured } from "./supabase";

/* Dados de catálogo: mudam pouco, ficam 1 minuto em cache. */
export const useSettings = () =>
  useQuery({
    queryKey: ["settings"],
    queryFn: api.getSettings,
    enabled: isConfigured,
    staleTime: 60_000,
  });
export const useHours = () =>
  useQuery({
    queryKey: ["hours"],
    queryFn: api.getHours,
    enabled: isConfigured,
    staleTime: 60_000,
  });
export const useServices = () =>
  useQuery({
    queryKey: ["services"],
    queryFn: api.getServices,
    enabled: isConfigured,
    staleTime: 60_000,
  });
export const useBarbers = () =>
  useQuery({
    queryKey: ["barbers"],
    queryFn: api.getBarbers,
    enabled: isConfigured,
    staleTime: 60_000,
  });
export const useBarberServices = () =>
  useQuery({
    queryKey: ["barber_services"],
    queryFn: api.getBarberServices,
    enabled: isConfigured,
    staleTime: 60_000,
  });

/* Chaves que mudam juntas quando a agenda é alterada: agenda, dashboard, clientes e financeiro. */
export const AGENDA_KEYS = [
  ["appointments"],
  ["dashboard"],
  ["customer_appts"],
  ["payments"],
  ["blocks"],
  ["slots"],
  ["days"],
  ["pending"],
];
