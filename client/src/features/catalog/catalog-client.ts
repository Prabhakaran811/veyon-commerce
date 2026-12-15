"use client";

import { useQuery } from "@tanstack/react-query";
import { getApiData, mutateApiData, ApiRequestError } from "@/services/api";
import { ensureAccess } from "@/features/auth/use-session";
import { listing, publicCategoriesKey, publicCategorySchema } from "./taxonomy";

export function usePublicCategories(page = 1) {
  return useQuery({
    queryKey: [...publicCategoriesKey, page],
    queryFn: async ({ signal }) => (await getApiData("/categories?page=" + page + "&limit=20", listing(publicCategorySchema), signal)).data,
    staleTime: 0,
    refetchOnMount: "always",
  });
}

export async function withAccess<T>(request: () => Promise<T>): Promise<T> {
  try {
    return await request();
  } catch (error) {
    if (!(error instanceof ApiRequestError) || error.status !== 401) throw error;
    await ensureAccess();
    return request();
  }
}

export { mutateApiData };
