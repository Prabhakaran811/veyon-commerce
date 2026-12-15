"use client";

import { Activity } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useBackendHealth } from "@/hooks/use-backend-health";

export function BackendStatus() {
  const { isFetching, isError, isSuccess, refetch } = useBackendHealth();
  const label = isFetching ? "Checking API connection…" : isSuccess ? "API connected" : "API unavailable";
  return (
    <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-border bg-background p-5">
      <div className="flex items-center gap-3">
        <Activity aria-hidden="true" className="text-primary" />
        <div>
          <h2 className="text-sm font-semibold">Backend connection</h2>
          <p role="status" className="mt-1 text-sm text-muted-foreground">{label}</p>
        </div>
      </div>
      {isError && <Button variant="secondary" onClick={() => void refetch()} disabled={isFetching}>Retry</Button>}
    </div>
  );
}
