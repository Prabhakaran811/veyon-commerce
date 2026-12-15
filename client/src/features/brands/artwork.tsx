import { Factory } from "lucide-react";
import { cn } from "@/lib/utils";

export function BrandArtwork({ url, banner = false, className }: { url: string | null | undefined; banner?: boolean; className?: string }) {
  return <div className={cn("grid place-items-center overflow-hidden rounded-md border border-border bg-muted",
    banner ? "aspect-[4/1] w-full" : "size-14 shrink-0", className)}>
    {url
      // Storage URLs are public and previews use local blob URLs.
      // eslint-disable-next-line @next/next/no-img-element
      ? <img src={url} alt="" referrerPolicy="no-referrer" loading="lazy"
          className={cn("size-full", banner ? "object-cover" : "object-contain p-1.5")} />
      : <Factory size={23} className="text-primary" aria-hidden="true" />}
  </div>;
}
