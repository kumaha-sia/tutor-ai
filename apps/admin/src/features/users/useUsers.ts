import { useCallback, useEffect, useRef, useState } from "react";
import { usersApi } from "../../infrastructure/api/users";
import type { AdminUser } from "../../domain/types";
import { useToast } from "../../shared/components/toast";
import { fmtDate, fmtNum, pick } from "../../shared/lib/format";

export const USERS_PAGE_SIZE = 20;

const userName = (u: AdminUser): string =>
  String(pick(u, ["name", "displayName"]) ?? pick(u, ["email"]) ?? u.id);

export function useUsers(initialQuery: string) {
  const toast = useToast();
  const [q, setQ] = useState(initialQuery);
  const [plan, setPlan] = useState("");
  const [offset, setOffset] = useState(0);
  const [items, setItems] = useState<AdminUser[]>([]);
  const [total, setTotal] = useState<number | undefined>(undefined);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [nonce, setNonce] = useState(0);
  const seq = useRef(0);
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null);

  /* Query dari search topbar: terapkan + reset ke halaman pertama. */
  const lastInitial = useRef(initialQuery);
  useEffect(() => {
    if (initialQuery !== lastInitial.current) {
      lastInitial.current = initialQuery;
      setQ(initialQuery);
      setOffset(0);
    }
  }, [initialQuery]);

  useEffect(() => {
    const my = ++seq.current;
    setLoading(true);
    setError(null);
    usersApi
      .list(q, plan, USERS_PAGE_SIZE, offset)
      .then((data) => {
        if (my !== seq.current) return;
        const list = Array.isArray(data)
          ? data
          : ((pick(data, ["items", "users", "results"]) as AdminUser[] | undefined) ?? []);
        const t = pick(data, ["total", "totalCount", "count"]);
        setItems(list);
        setTotal(t === undefined ? undefined : Number(t));
      })
      .catch((err: unknown) => {
        if (my === seq.current) setError(err);
      })
      .finally(() => {
        if (my === seq.current) setLoading(false);
      });
  }, [q, plan, offset, nonce]);

  const search = useCallback((value: string) => {
    if (debounce.current) clearTimeout(debounce.current);
    debounce.current = setTimeout(() => {
      setQ(value.trim());
      setOffset(0);
    }, 350);
  }, []);

  const filterPlan = useCallback((value: string) => {
    setPlan(value);
    setOffset(0);
  }, []);

  const reload = useCallback(() => setNonce((n) => n + 1), []);
  const prevPage = useCallback(
    () => setOffset((o) => Math.max(0, o - USERS_PAGE_SIZE)),
    [],
  );
  const nextPage = useCallback(() => setOffset((o) => o + USERS_PAGE_SIZE), []);

  const grantPremium = useCallback(
    async (user: AdminUser, days: number, reason: string) => {
      const until = new Date(Date.now() + days * 86_400_000).toISOString();
      const out = await usersApi.grantPlan(user.id, until, reason);
      toast(
        `Premium aktif untuk ${userName(user)} sampai ${fmtDate(out?.until || until)}` +
          (out?.grantedSeconds
            ? ` (${fmtNum(Math.round(out.grantedSeconds / 60))} menit voice).`
            : "."),
        "ok",
      );
      reload();
    },
    [reload, toast],
  );

  const revokePremium = useCallback(
    async (user: AdminUser, reason: string) => {
      const out = await usersApi.revokePlan(user.id, reason);
      toast(
        out?.revoked
          ? `Premium ${userName(user)} dicabut (${out.revoked} entitlement).`
          : `${userName(user)} tidak punya entitlement berbayar aktif untuk dicabut.`,
        "ok",
      );
      reload();
    },
    [reload, toast],
  );

  return {
    q, plan, offset, items, total, loading, error,
    search, filterPlan, reload, prevPage, nextPage, grantPremium, revokePremium,
  };
}
