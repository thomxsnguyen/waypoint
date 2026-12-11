import Link from "next/link";
export default function Privacy() {
  return (
    <main className="container legal">
      <Link href="/trips">← Waypoint</Link>
      <h1>Privacy</h1>
      <p>
        Waypoint stores an authentication account identifier, your trips, saved
        place identifiers, activity schedules, notes, budgets, expenses,
        reservations, packing lists, and destinations so you can reopen your
        plans. Trips are accessible only through the owning account.
      </p>
      <p>
        Clerk manages account registration and sign-in. Its processing is
        described in the{" "}
        <a href="https://clerk.com/legal/privacy">Clerk Privacy Policy</a>.
        Waypoint does not store your password.
      </p>
      <p>
        Place search sends your search text and destination to Google. Resolving
        saved places sends their Google place identifiers. Travel-time estimates
        send Google place identifiers, travel mode, and transit departure times
        to Google. Loading the map connects your browser to Google. See the{" "}
        <a href="https://policies.google.com/privacy">Google Privacy Policy</a>.
      </p>
      <p>
        With your permission, Waypoint uses your location to suggest a departure
        city. Your browser matches coordinates against city data from{" "}
        <a href="https://www.geonames.org/">GeoNames</a> (
        <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>)
        and keeps the city for this tab session. The planner sends the city with
        your trip request. Precise coordinates stay in your browser.
      </p>
      <p>
        When you request AI activity suggestions, Waypoint sends the trip
        destination to the configured model server.
      </p>
      <p>
        Deleting a trip removes its organizer, saved places, days, and
        activities from the active database. Database backups may retain older
        records until they expire under the deployment operator’s retention
        policy. Operational logs record request status and timing without
        authorization tokens or note content.
      </p>
      <p>
        Contact the operator of this deployment for account data requests and
        its backup retention period.
      </p>
    </main>
  );
}
