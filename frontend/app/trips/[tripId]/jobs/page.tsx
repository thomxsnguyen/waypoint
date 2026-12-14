import { redirect } from "next/navigation";

export default async function LegacyJobsPage({
  params,
}: {
  params: Promise<{ tripId: string }>;
}) {
  const { tripId } = await params;
  redirect(`/trips/${encodeURIComponent(tripId)}`);
}
