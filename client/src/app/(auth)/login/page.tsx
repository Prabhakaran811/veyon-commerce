import { AuthForm } from "@/features/auth/auth-form";

export const metadata = { title: "Sign in" };

export default async function Page({ searchParams }: {
  searchParams: Promise<{ next?: string | string[]; google?: string | string[] }>;
}) {
  const { next, google } = await searchParams;
  return <AuthForm mode="login" next={typeof next === "string" ? next : undefined}
    google={typeof google === "string" ? google : undefined} />;
}
