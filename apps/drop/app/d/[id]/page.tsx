import { DropReceiveClient } from "@/components/drop-receive-client";

export default async function DropReceivePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <DropReceiveClient id={id} />;
}
