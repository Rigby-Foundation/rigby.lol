import type { Metadata } from "next";
import { DeveloperClient } from "@/components/developer-client";

export const metadata: Metadata = {
  title: "Developer OAuth2 / OIDC Portal — RigbyID",
};

export default function DeveloperPage() {
  return <DeveloperClient />;
}
