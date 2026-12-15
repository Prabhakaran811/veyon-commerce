import { CircleAlert, LoaderCircle, PackageOpen } from "lucide-react";
import { Button } from "@/components/ui/button";

export function LoadingState() {
  return (
    <div role="status" className="flex items-center gap-3 py-8 text-muted-foreground">
      <LoaderCircle aria-hidden="true" className="motion-safe:animate-spin" size={20} /> Loading…
    </div>
  );
}

export function EmptyState({ title, description }: { title: string; description: string }) {
  return (
    <div className="rounded-lg border border-border bg-background p-7 sm:p-10">
      <PackageOpen aria-hidden="true" className="text-primary" />
      <h2 className="mt-4 text-lg font-semibold">{title}</h2>
      <p className="mt-2 text-muted-foreground">{description}</p>
    </div>
  );
}

export function ErrorState({ retry }: { retry: () => void }) {
  return (
    <div role="alert" className="rounded-lg border border-border bg-background p-7">
      <CircleAlert aria-hidden="true" className="text-destructive" />
      <h1 className="my-3 text-xl font-semibold">The page could not load</h1>
      <Button onClick={retry}>Try again</Button>
    </div>
  );
}
