import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { getApiData } from "@/services/api";

export function useBackendHealth() {
  return useQuery({
    queryKey: ["api", "health"],
    queryFn: ({ signal }) => getApiData("/health", z.object({ status: z.literal("ok") }), signal),
    retry: false,
  });
}
