"use client";

import { useQuery } from "@tanstack/react-query";
import { ApiRequestError, getApiData, postApiData } from "@/services/api";
import { authOptionsSchema, sessionKey, sessionSchema } from "./session";

export function useAuthOptions() {
  return useQuery({
    queryKey: ["auth", "options"],
    queryFn: async () => (await getApiData("/auth/options", authOptionsSchema)).data,
    retry: false,
  });
}

export function useSession() {
  return useQuery({
    queryKey: sessionKey,
    queryFn: async () => {
      try {
        return (await getApiData("/auth/session", sessionSchema)).data;
      } catch (error) {
        if (error instanceof ApiRequestError && error.status === 401) return null;
        throw error;
      }
    },
    retry: false,
  });
}

export async function ensureAccess() {
  async function refreshIfNeeded() {
    try {
      await getApiData("/auth/me", sessionSchema);
    } catch (error) {
      if (!(error instanceof ApiRequestError) || error.status !== 401) throw error;
      await postApiData("/auth/refresh", undefined, sessionSchema);
    }
  }
  return navigator.locks ? navigator.locks.request("veyon-auth-refresh", refreshIfNeeded) : refreshIfNeeded();
}
