import type { Metadata } from "next";
import { AdminClient } from "@/components/admin-client";

export const metadata: Metadata = {
  title: "Crawler Admin — RigbySearch",
};

export default function AdminPage() {
  return <AdminClient />;
}
