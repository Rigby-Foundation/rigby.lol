import { MeetRoom } from "@/components/meet-room";

export default async function RoomPage(props: { params: Promise<{ room: string }> }) {
  const { room } = await props.params;
  return <MeetRoom roomId={room} />;
}
