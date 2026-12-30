import { Suspense } from "react";
import { LoginPageClient } from "@/components/login-page-client";

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="py-16 text-center text-xs font-mono text-zinc-500">Loading...</div>}>
      <LoginPageClient />
    </Suspense>
  );
}
