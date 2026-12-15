"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { useSession, ensureAccess } from "@/features/auth/use-session";
import { isStaff } from "@/features/auth/session";
import { ApiRequestError, getApiData, postApiData } from "@/services/api";
import { entrySchema, stateSchema, type Action, type Entry, type ShoppingState } from "./model";

type Guest = { entries: Entry[]; merge: { owner: string; token: string } | null };
const useGuest = create<Guest>()(persist<Guest>(() => ({ entries: [], merge: null }), {
  name: "veyon-guest-shopping-v1", skipHydration: true,
}));
const guestCounts = (entries: Entry[]) => ({
  cartCount: entries.reduce((sum, row) => sum + (row.list === "CART" ? row.quantity : 0), 0),
  wishlistCount: entries.filter(row => row.list === "WISHLIST").length,
});
const accountKey = (owner: string) => ["shopping", "account", owner] as const;
const locked = <T,>(work: () => Promise<T>) => navigator.locks
  ? navigator.locks.request("veyon-guest-shopping", work)
  : work();

async function withAccess<T>(work: () => Promise<T>) {
  try { return await work(); }
  catch (error) {
    if (!(error instanceof ApiRequestError) || error.status !== 401) throw error;
    await ensureAccess();
    return work();
  }
}

type ShoppingContext = {
  state?: ShoppingState; loading: boolean; busy: boolean; unavailable: boolean; error?: string;
  retry: () => void; perform: (action: Action, success?: string) => Promise<boolean>;
  cartCount: number; wishlistCount: number;
};
const Context = createContext<ShoppingContext | null>(null);
const message = (e: unknown) => e instanceof Error ? e.message : "Shopping request failed. Try again.";

export function ShoppingProvider({ children }: { children: ReactNode }) {
  const session = useSession();
  const client = useQueryClient();
  const user = session.data;
  const staff = Boolean(user && isStaff(user.role));
  const owner = user && !staff ? user.id : null;
  const [ready, setReady] = useState(false);
  const [toast, setToast] = useState<{ text: string; error: boolean }>();
  const [mergeNotice, setMergeNotice] = useState<{ owner: string; notices: string[] }>();
  const guest = useGuest();
  const acting = useRef(false);
  const scope = useRef<string | null>(null);
  useEffect(() => {
    void Promise.resolve(useGuest.persist.rehydrate()).finally(() => setReady(true));
    const listen = (event: StorageEvent) => {
      if (event.key === "veyon-guest-shopping-v1") void useGuest.persist.rehydrate();
    };
    window.addEventListener("storage", listen);
    return () => window.removeEventListener("storage", listen);
  }, []);
  useEffect(() => {
    scope.current = owner;
    client.removeQueries({ predicate: query => query.queryKey[0] === "shopping" &&
      query.queryKey[1] === "account" && query.queryKey[2] !== owner });
  }, [owner, client]);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(undefined), 4500);
    return () => clearTimeout(timer);
  }, [toast]);

  const guestKey = ["shopping", "guest", guest.entries] as const;
  const account = useQuery({
    queryKey: accountKey(owner ?? ""),
    enabled: ready && Boolean(owner),
    staleTime: 0, retry: false, refetchInterval: 60_000,
    queryFn: async ({ signal }) => {
      if (!owner) throw new Error("Sign in to view your account cart.");
      return locked(async () => {
        await useGuest.persist.rehydrate();
        const current = useGuest.getState();
        if (current.entries.length && (!current.merge || current.merge.owner === owner)) {
          const pending = current.merge ?? { token: crypto.randomUUID(), owner };
          useGuest.setState({ merge: pending });
          const { data } = await withAccess(() => postApiData("/cart/merge", {
            token: pending.token, entries: current.entries, expectedAccount: owner,
          }, stateSchema));
          useGuest.setState({ entries: [], merge: null });
          if (data.notices.length) setMergeNotice({ owner, notices: data.notices });
          return data;
        }
        return (await withAccess(() => getApiData("/cart", stateSchema, signal))).data;
      });
    },
  });
  const local = useQuery({
    queryKey: guestKey, enabled: ready && !session.isPending && !session.isError && !user,
    staleTime: 0, retry: false, refetchInterval: 60_000,
    queryFn: async () => (await postApiData("/cart/validate", { entries: guest.entries }, stateSchema)).data,
  });
  const mutation = useMutation({
    mutationFn: async (action: Action) => {
      if (staff || !ready) throw new Error("Use a customer account to shop.");
      if (owner) {
        await client.cancelQueries({ queryKey: accountKey(owner) });
        const { data } = await withAccess(() => postApiData("/cart/actions", { expectedAccount: owner, action }, stateSchema));
        if (scope.current === owner) client.setQueryData(accountKey(owner), data);
        return;
      }
      await locked(async () => {
        await useGuest.persist.rehydrate();
        const current = useGuest.getState();
        if (current.merge) throw new Error("Sign back into the account that started syncing this guest list.");
        const { data } = await postApiData("/cart/validate", { entries: current.entries, action }, stateSchema);
        const entries = data.items.map(item => entrySchema.parse(item));
        client.setQueryData(["shopping", "guest", entries], data);
        useGuest.setState({ entries });
      });
    },
  });
  const query = owner ? account : local;
  const state = !staff && !session.isPending && !session.isError ? query.data : undefined;
  const counts = state ?? (!user && ready ? guestCounts(guest.entries) : { cartCount: 0, wishlistCount: 0 });
  const value: ShoppingContext = {
    state, ...counts, unavailable: staff,
    loading: !ready || session.isPending || (!staff && query.isPending && !session.isError),
    busy: mutation.isPending,
    error: session.error ? message(session.error) : query.error ? message(query.error) : undefined,
    retry: () => { if (session.isError) void session.refetch(); else void query.refetch(); },
    perform: async (action, success) => {
      if (acting.current || !ready || session.isPending || session.isError || staff || (owner && !account.data)) return false;
      acting.current = true;
      try {
        await mutation.mutateAsync(action);
        if (success) setToast({ text: success, error: false });
        return true;
      } catch (error) {
        setToast({ text: message(error), error: true });
        return false;
      } finally { acting.current = false; }
    },
  };
  const notices = mergeNotice?.owner === owner ? mergeNotice?.notices : undefined;
  return <Context.Provider value={value}>
    {children}
    {notices?.length ? <aside className="fixed bottom-20 right-4 z-50 max-h-72 max-w-sm overflow-auto rounded-lg border bg-background p-4 shadow-lg" role="status">
      <strong>Guest cart synced with adjustments</strong>
      <ul className="my-2 list-disc pl-5 text-sm">{notices.map((notice, index) => <li key={index}>{notice}</li>)}</ul>
      <button className="text-sm font-semibold text-primary" onClick={() => setMergeNotice(undefined)}>Dismiss</button>
    </aside> : null}
    {toast && <div role={toast.error ? "alert" : "status"} className="fixed bottom-5 right-4 z-50 max-w-sm rounded-lg border bg-background px-4 py-3 text-sm font-semibold shadow-lg">
      {toast.text}
    </div>}
  </Context.Provider>;
}

export function useShopping() {
  const shopping = useContext(Context);
  if (!shopping) throw new Error("Shopping controls require the storefront layout.");
  return shopping;
}
