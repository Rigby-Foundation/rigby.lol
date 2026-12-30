import { Suspense } from "react";
import { AuthorizeClient } from "@/components/authorize-client";

export default function AuthorizePage() {
  return (
    <Suspense fallback={<div className="py-16 text-center text-xs font-mono text-zinc-500">Preparing authorization...</div>}>
      <AuthorizeClient />
    </Suspense>
  );
}
