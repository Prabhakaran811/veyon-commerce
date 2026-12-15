import { AuthForm } from "@/features/auth/auth-form";

export const metadata = { title: "Forgot password" };

export default function Page() {
  return <AuthForm mode="forgot" />;
}
