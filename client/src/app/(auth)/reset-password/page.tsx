import { AuthForm } from "@/features/auth/auth-form";

export const metadata = { title: "Reset password", referrer: "no-referrer" };

export default function Page() {
  return <AuthForm mode="reset" />;
}
