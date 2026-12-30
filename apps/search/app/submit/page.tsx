import type { Metadata } from "next";
import { SubmitClient } from "@/components/submit-client";

export const metadata: Metadata = {
  title: "Submit URL — RigbySearch",
};

export default function SubmitPage() {
  return <SubmitClient />;
}
