import { Brand } from "@/components/brand";
export default function Privacy() {
  return (
    <main className="container legal">
      <Brand href="/trips" />
      <h1>Privacy</h1>
      <p>
        Waypoint stores an authentication account identifier, your trips, saved
        place identifiers, activity schedules, notes, budgets, expenses,
        reservations, packing lists, and destinations so you can reopen your
        plans. New trips are private.
      </p>
      <p>
        When you import a booking, your browser reads the pasted text, file or
        matching Gmail messages. The original documents and inbox access token
        stay in your browser. Waypoint saves the booking fields you approve,
        which can include passenger names, confirmation codes, dates, addresses
        and costs, plus a hash to recognize repeat imports. Names you enter to
        split an expense stay in the trip owner’s private Organizer.
      </p>
      <p>
        If you share a trip, the first other signed-in account to accept each
        invitation can see the trip name, destination, dates, itinerary, saved
        places and their notes. Editors can also change the itinerary and add
        places. The Organizer, imported bookings and trip description stay
        private to the owner. Only the owner sees the name you enter when joining.
        The owner can remove access, but copies already printed or exported
        remain with the recipient.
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
        When you choose “Use my current location,” Waypoint asks your browser
        for your position once. Your browser matches it against city data from{" "}
        <a href="https://www.geonames.org/">GeoNames</a> (
        <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>)
        and suggests a departure city. You can confirm it or enter another city.
        Precise coordinates stay in your browser.
      </p>
      <p>
        When you request AI activity suggestions, Waypoint sends the trip
        destination to the configured model server.
      </p>
      <p>
        Deleting a trip removes its invitations, memberships, organizer, saved places, days, and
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
