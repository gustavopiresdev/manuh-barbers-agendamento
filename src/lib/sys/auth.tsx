import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { Session } from "@supabase/supabase-js";
import { sb } from "./supabase";
import { getMe } from "./api";
import type { Staff } from "./types";

/** Sessão do Supabase Auth, atualizada em tempo real (login, logout, renovação de token). */
export function useSession() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  useEffect(() => {
    const c = sb();
    c.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = c.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);
  return session;
}

export function useStaff(session: Session | null | undefined) {
  return useQuery({
    queryKey: ["me", session?.user.id],
    queryFn: getMe,
    enabled: !!session,
    staleTime: 5 * 60_000,
  });
}

const MeCtx = createContext<Staff | null>(null);
export const MeProvider = ({ me, children }: { me: Staff; children: ReactNode }) => (
  <MeCtx.Provider value={me}>{children}</MeCtx.Provider>
);
export function useMe() {
  const me = useContext(MeCtx);
  if (!me) throw new Error("useMe fora da central");
  return me;
}
export const useIsOwner = () => useMe().role === "dono";

export function useSignOut() {
  const qc = useQueryClient();
  return async () => {
    await sb().auth.signOut();
    qc.clear();
  };
}
