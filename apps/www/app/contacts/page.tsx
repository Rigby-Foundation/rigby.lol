import type { Metadata } from "next";
import { ContactsClient } from "@/components/contacts-client";

export const metadata: Metadata = {
  title: "Contacts — Rigby",
  description: "Direct contacts for Rigby Foundation main developer and support.",
};

export default function ContactsPage() {
  return <ContactsClient />;
}
