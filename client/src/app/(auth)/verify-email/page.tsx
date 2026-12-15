import { AuthForm } from "@/features/auth/auth-form";

export const metadata = { title: "Verify email", referrer: "no-referrer" };

export default function Page() {
  return <AuthForm mode="verify" />;
}
