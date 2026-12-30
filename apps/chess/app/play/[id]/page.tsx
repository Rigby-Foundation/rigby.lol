import { LiveGameClient } from "@/components/live-game-client";

export default async function LiveGamePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <LiveGameClient gameId={id} />;
}
