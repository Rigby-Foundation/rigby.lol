import { P2PReceiveClient } from "@/components/p2p-receive-client";

export default async function P2PReceivePage({
  params,
}: {
  params: Promise<{ roomId: string }>;
}) {
  const { roomId } = await params;
  return <P2PReceiveClient roomId={roomId} />;
}
