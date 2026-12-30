"use client";

import * as React from "react";
import { useSearchParams } from "next/navigation";
import { AuthCard } from "./auth-card";
import { useRigbyId } from "./id-shell";

export function LoginPageClient() {
  const sp = useSearchParams();
  const nextUrl = sp.get("next") || "/";
  const { user, loading } = useRigbyId();

  React.useEffect(() => {
    if (!loading && user) {
      const target = nextUrl.startsWith("/") && !nextUrl.startsWith("//") ? nextUrl : "/";
      window.location.href = target;
    }
  }, [loading, user, nextUrl]);

  if (loading) {
    return <div className="py-16 text-center font-mono text-xs text-zinc-500">Checking session...</div>;
  }

  return <AuthCard nextUrl={nextUrl} />;
}
