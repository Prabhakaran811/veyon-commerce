import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Providers } from "@/components/providers";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "VEYON Commerce", template: "%s | VEYON Commerce" },
  description: "Industrial automation, electrical, instrumentation and IIoT products.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="flex min-h-screen flex-col bg-muted text-foreground antialiased">
        <a href="#main" className="sr-only focus:not-sr-only focus:p-3">Skip to main content</a>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
