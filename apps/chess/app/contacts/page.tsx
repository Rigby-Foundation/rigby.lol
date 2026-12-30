import type { Metadata } from "next";
import { ChessContactsClient } from "@/components/contacts-client";

export const metadata: Metadata = {
  title: "Contacts — Rigby Chess",
  description: "Direct contacts for Rigby main developer and support.",
};

export default function ChessContactsPage() {
  return <ChessContactsClient />;
}
