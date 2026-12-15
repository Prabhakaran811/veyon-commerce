import type { ComponentProps } from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const button = cva(
  "inline-flex items-center justify-center gap-2 rounded-md text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground hover:bg-primary/85",
        secondary: "border border-border bg-background text-foreground hover:bg-muted",
        ghost: "hover:bg-muted",
      },
      size: { default: "min-h-11 px-4", sm: "min-h-9 px-3" },
    },
    defaultVariants: { variant: "default", size: "default" },
  },
);

export function Button({ asChild, variant, size, className, type, ...props }:
  ComponentProps<"button"> & VariantProps<typeof button> & { asChild?: boolean }) {
  const Component = asChild ? Slot : "button";
  return <Component {...props} type={asChild ? undefined : type ?? "button"} className={cn(button({ variant, size }), className)} />;
}
