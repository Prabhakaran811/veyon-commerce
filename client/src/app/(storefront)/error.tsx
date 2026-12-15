"use client";

import { ErrorState } from "@/components/page-state";
import { PageContainer } from "@/components/store-shell";

export default function ErrorPage({ reset }: { reset: () => void }) {
  return <PageContainer className="py-8"><ErrorState retry={reset} /></PageContainer>;
}
