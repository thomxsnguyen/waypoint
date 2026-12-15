import { redirect } from "next/navigation";

// Old bookmarks need only an HTTP redirect, without rendering a trip layout.
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ tripId: string }> },
) {
  const { tripId } = await params;
  redirect(`/trips/${encodeURIComponent(tripId)}/itinerary#discover`);
}
