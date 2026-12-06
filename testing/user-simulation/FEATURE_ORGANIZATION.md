# Finding the next action

| Screen | Primary job | Observed organization | Suggested change |
| --- | --- | --- | --- |
| Sign-in / My trips | Enter the workspace and reopen a trip | The synthetic account flow returns to the requested trip. New trip is a single dashboard action. | Keep trip creation here. Test real signup separately. |
| Trip overview | Orient the traveler | Trip dates and the persistent trip navigation establish context. | Give an empty trip a direct path to finding its first place. |
| Discover & save | Build the shortlist | Search, saved places, provider ratings and outbound links belong together. Saving a place and assigning it to a day require separate screens. | Offer an optional “Schedule” action on a saved place that opens the existing activity form with the place selected. |
| Itinerary and map | Arrange visits for a day | List-to-marker selection and day switching share context. A map failure can be isolated while activities remain editable. | Keep the map next to its day. Preserve accessible list controls as an alternative to markers. |
| Optimization dialog | Compare a proposed day with the saved one | Generate, review, cancel and apply form one task. Mode, origin, fixed times and visiting windows compete for space on mobile. | Show the comparison and explicit apply action together. Group less frequently changed constraints in an expandable section. |
| Organizer | Track trip logistics | Expenses, reservations, packing and additional destinations share a screen. Additional destinations and saved places use different workflows. | Place destination context near Discover and explain the difference between a search area and a scheduled stop. Keep logistics grouped. |
| Printable itinerary | Take the schedule offline | The export follows itinerary creation. | Keep it secondary to editing. |

A separate simulation page would add a navigation step to a preview that already supports cancellation. Account settings, legal-page navigation, and live signup were outside the observed screen audit.
