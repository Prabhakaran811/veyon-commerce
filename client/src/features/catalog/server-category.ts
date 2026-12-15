import { cache } from "react";
import { notFound } from "next/navigation";
import { ApiRequestError, getApiData } from "@/services/api";
import { publicCategorySchema } from "./taxonomy";

export const readCategory = cache(async (slug: string) => {
  try {
    return (await getApiData("/categories/" + encodeURIComponent(slug), publicCategorySchema)).data;
  } catch (error) {
    if (error instanceof ApiRequestError && error.status === 404) notFound();
    throw error;
  }
});
