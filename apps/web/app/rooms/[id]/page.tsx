import RoomPage from '@/components/room'

export default async function RoomRoute({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return <RoomPage key={id} id={id} />
}
