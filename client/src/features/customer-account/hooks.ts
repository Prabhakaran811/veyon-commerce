"use client";

import { useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { isStaff } from "@/features/auth/session";
import { ensureAccess, useSession } from "@/features/auth/use-session";
import { ApiRequestError, getApiData, mutateApiData } from "@/services/api";
import { addressRecord, businessRecord, deletion } from "./model";

const addresses = "/account/addresses";
const billing = "/account/billing-profiles";
const prefix = "private-customer-account";

async function withAccess<T>(work: () => Promise<T>, signal?: AbortSignal) {
  try { return await work(); }
  catch (error) {
    if (!(error instanceof ApiRequestError) || error.status !== 401 || signal?.aborted) throw error;
    await ensureAccess();
    signal?.throwIfAborted();
    return work();
  }
}

export function useCustomerRecords(expectedOwner: string) {
  const session = useSession();
  const client = useQueryClient();
  const owner = session.data && !isStaff(session.data.role) ? session.data.id : null;
  const allowed = owner === expectedOwner;
  useEffect(() => {
    if (session.isPending) return;
    client.removeQueries({ predicate: query => query.queryKey[0] === prefix && query.queryKey[1] !== owner });
  }, [client, owner, session.isPending]);
  const base = [prefix, expectedOwner];
  const headers = { "X-VEYON-Account": expectedOwner };
  const saved = useQuery({
    queryKey: [...base, "addresses"], enabled: allowed, retry: false,
    queryFn: ({ signal }) => withAccess(async () => (await getApiData(addresses, z.array(addressRecord), signal, headers)).data, signal),
  });
  const profiles = useQuery({
    queryKey: [...base, "business"], enabled: allowed, retry: false,
    queryFn: ({ signal }) => withAccess(async () => (await getApiData(billing, z.array(businessRecord), signal, headers)).data, signal),
  });
  const mutation = useMutation({
    gcTime: 0,
    mutationFn: async ({ type, method, suffix = "", body }: {
      type: "addresses" | "business"; method: "POST" | "PATCH" | "DELETE"; suffix?: string; body?: unknown;
    }) => {
      if (!allowed) throw new Error("Your signed-in customer account changed.");
      const basePath = type === "addresses" ? addresses : billing;
      if (method === "DELETE") {
        return (await withAccess(() => mutateApiData(basePath + suffix, method, undefined, deletion, headers))).data;
      }
      if (type === "addresses") await withAccess(() => mutateApiData(basePath + suffix, method, body, addressRecord, headers));
      else await withAccess(() => mutateApiData(basePath + suffix, method, body, businessRecord, headers));
      return null;
    },
    onSuccess: () => client.invalidateQueries({ queryKey: base }),
  });
  return { allowed, checking: session.isPending, saved, profiles, mutation };
}
