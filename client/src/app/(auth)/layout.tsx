import type { ReactNode } from "react";
import { PageContainer, StoreShell } from "@/components/store-shell";

export default function AuthLayout({ children }: { children: ReactNode }) {
  return <StoreShell><PageContainer className="max-w-xl py-12">{children}</PageContainer></StoreShell>;
}
