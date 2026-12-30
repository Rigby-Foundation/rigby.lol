import type { Metadata } from "next";
import { StatsClient } from "@/components/stats-client";

export const metadata: Metadata = {
  title: "Index & 3-Tier Storage Stats — RigbySearch",
};

export default function StatsPage() {
  return <StatsClient />;
}
