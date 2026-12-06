# F05-itinerary

**UX-01 · Fixed and verified** Open the existing activity form from the saved venue, preselect it, and load trip days on demand. san-diego.spec.ts schedules five places, then reloads and checks all five. journey.spec.ts exercises a multiday trip.

**UX-03 · Fixed and verified** Register a browser unload guard only while the form is dirty. san-diego.spec.ts captures the beforeunload prompt and explicitly leaves. This is refresh protection; in-app Cancel discards a draft.
