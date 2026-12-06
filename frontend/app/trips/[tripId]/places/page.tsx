import { redirect } from "next/navigation";

export default async function SavedPlacesRedirect({
  params,
}: {
  params: Promise<{ tripId: string }>;
}) {
  const { tripId } = await params;
  redirect(`/trips/${tripId}/itinerary#discover`);
}
