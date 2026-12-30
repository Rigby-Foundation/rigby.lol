import { ChessReviewClient } from "@/components/chess-review-client";

export default async function ReviewGamePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <ChessReviewClient gameId={id} />;
}
