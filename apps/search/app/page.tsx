import { Suspense } from "react";
import { SearchClient } from "@/components/search-client";

export default function SearchHomePage() {
  return (
    <Suspense fallback={<div className="py-16 text-center font-mono text-xs text-zinc-500">Loading RigbySearch...</div>}>
      <SearchClient />
    </Suspense>
  );
}
