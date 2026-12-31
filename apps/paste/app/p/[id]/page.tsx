import { PasteClient } from "@/components/paste-client";

export default async function ViewPastePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <PasteClient pasteId={id} />;
}
