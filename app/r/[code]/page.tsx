import { RoomScreen } from "@/components/room/room-screen";

export default async function RoomPage({ params }: PageProps<"/r/[code]">) {
  const { code } = await params;
  return <RoomScreen code={code.toLowerCase()} />;
}
