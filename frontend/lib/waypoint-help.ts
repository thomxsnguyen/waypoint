export function waypointHelp(message: string) {
  if (
    /\b(plan|build|create|book|move|reschedule|change|find|recommend|reduce|replace|optimize|add|remove|compare)\b/i.test(message) &&
    !/^(how|where)\b/i.test(message.trim())
  )
    return "";
  if (/\b(budget|expenses?|reservations?)\b/i.test(message))
    return "Open your trip’s Organizer to review your budget, record expenses, and manage reservations.";
  if (/\b(export|download)\b/i.test(message))
    return "Open Trip planner and choose Export itinerary beside the day selector.";
  if (/\b(background|jobs?)\b/i.test(message))
    return "Open Background planning in your trip to follow planning jobs and review their status.";
  if (/\b(how|where)\b.*\b(save|find|discover)\b.*\bplaces?\b/i.test(message))
    return "In Trip planner, search under Discover places and save a result to your collection.";
  if (/\b(how|where)\b.*\b(create|start|new)\b.*\btrip\b/i.test(message))
    return "Go to My trips, choose New trip, and enter your destination and travel dates.";
  return "";
}
