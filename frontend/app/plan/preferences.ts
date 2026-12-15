export function budgetMention(message: string) {
  const match = message.match(
    /\b(?:i have|(?:my |our )?budget(?: is| of)?)\s*[:=]?\s*([$€£](?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?)\b(?![.,]\d)/i,
  );
  if (!match || match.index === undefined) return;
  // Only treat a trip total as an Organizer budget. Don't strip a rate
  // or currency qualifier while copying an amount out of a sentence.
  const before =
    message
      .slice(0, match.index)
      .split(/[.!?\n]/)
      .at(-1) ?? "";
  const after = message
    .slice(match.index + match[0].length)
    .split(/[.!?\n]/)[0];
  if (
    /^\s*(?:a |\/\s*)(?:day|night|week|person|traveler|head)\b/i.test(after) ||
    /\b(?:per|each|daily|nightly|CAD|AUD|NZD|HKD|SGD|MXN)\b/i.test(
      before + " " + after,
    )
  )
    return;
  return match[1];
}

export function plannedUSD(preferences: string) {
  const mention = budgetMention(preferences);
  if (!mention?.startsWith("$")) return;
  const cents = Math.round(Number(mention.slice(1).replaceAll(",", "")) * 100);
  if (cents > 0 && cents <= 99999999999) return cents;
}

// Only a complete, explicit question can recall a private amount.
// A prompt to change the budget or plan around it isn't a read.
export const budgetQuestion =
  /^(?:what(?:['’]s| is| was)|(?:please )?(?:show me|remind me of)) (?:my |our |the )?(?:total |trip )*budget(?: again)?[.!?]*$/i;

// Carry explicit planning constraints, never the entire conversation, into
// the editable draft. Keep negations and qualifiers such as "one of us".
const interest =
  /\b(?:(?:i|we)\s+(?:love|enjoy|prefer|like|dislike|hate|avoid|(?:don['’]t|do not)\s+(?:like|want|enjoy)|(?:am|are) interested in|want to (?:eat|see|try|explore|sleep in|avoid))\b[^.!?;\n]*|(?:(?:one|two|three|four|five|six|\d+) of us (?:is|are)|we are|we['’]re|i am|i['’]m) (?:a )?(?:vegetarian|vegan|pescatarian|gluten[- ]free|dairy[- ]free)s?\b)/gi;
const request =
  /^(?:(?:can|could|would) you |please )?(make (?:day \d+|the trip) (?:cheaper|less busy|more relaxing)|add (?:more |some )?(?:food places|restaurants|caf[eé]s|parks|museums|local restaurants))(?: please)?[.!?]*$/i;
// In a request that also names a place or dates, carry only the explicit
// travel style, climate or transport phrase into subsequent planning.
const qualifiers =
  /\b(?:(?:cheap|affordable|budget[- ]friendly|low[- ]cost|luxury|relaxing|quiet|active|adventurous|romantic|family[- ]friendly) (?:trip|vacation|holiday|weekend|getaway|itinerary)|(?:somewhere|anywhere) (?:warm|cool|sunny|snowy|quiet|walkable|relaxing|tropical|affordable|cheap)|without (?:a |my |our )?(?:rental )?car|car[- ]free|no driving|public transit only)\b/gi;

function interests(message: string) {
  const change = message.match(request);
  if (change) return [change[1]];
  const statements = Array.from(message.matchAll(interest), (match) =>
    match[0].trim(),
  );
  const rest = message.replace(interest, "");
  return [...statements, ...(rest.match(qualifiers) ?? [])];
}

// A new opinion about the same subject supersedes an older one. Keep other
// travelers' statements and free-form notes untouched.
function subject(item: string) {
  const preference = item
    .toLowerCase()
    .match(
      /^(i|we) (?:love|enjoy|prefer|like|dislike|hate|avoid|(?:don['’]t|do not) (?:like|want|enjoy)) (.+)$/,
    );
  return preference && preference[1] + " " + preference[2];
}

export function travelPreferences(old: string, message: string) {
  const budget = budgetMention(message);
  if (budget) {
    const prior = budgetMention(old);
    old = prior
      ? old.replace(prior, budget)
      : "Trip budget " + budget + (old ? "\n" + old : "");
  }
  const lines = old ? old.split("\n") : [];
  for (const item of interests(message)) {
    const key = subject(item);
    const prior = lines.findIndex(
      (line) =>
        line.toLowerCase() === item.toLowerCase() ||
        (key && subject(line) === key),
    );
    if (prior === -1) lines.push(item);
    else lines[prior] = item;
  }
  return lines.join("\n");
}

// Pure preference turns can be acknowledged without exposing the rest of
// the draft to a model or changing the pending destination/date question.
export function draftReply(
  message: string,
  preferences: string,
  travelers?: number,
) {
  if (
    budgetQuestion.test(message) ||
    /^recalculate (?:everything|the budget|our budget)[.!?]*$/i.test(message)
  ) {
    const budget = budgetMention(preferences);
    if (!budget) return "You haven’t set a total trip budget yet.";
    const cents = plannedUSD(preferences);
    const split =
      cents && travelers && travelers > 1
        ? " That’s about " +
          (cents / 100 / travelers).toLocaleString("en-US", {
            style: "currency",
            currency: "USD",
          }) +
          " each for " +
          travelers +
          " people."
        : "";
    return "Your total trip budget is " + budget + "." + split;
  }
  const budget = budgetMention(message);
  if (
    budget &&
    /^(?:actually[, ]+)?(?:(?:my |our )?(?:total |trip )*budget(?: is| of)?|i have)\s*[:=]?\s*[$€£][\d,.]+(?: total| USD)?[.!]*$/i.test(
      message,
    )
  ) {
    return "I’ve noted " + budget + " as your total trip budget.";
  }
  const entries = interests(message);
  if (!entries.length) return;
  // Leave mixed turns to the intake endpoint so explicit trip changes
  // (e.g. a new start date in the same message) still go through.
  if (!request.test(message)) {
    if (
      message
        .replace(interest, "")
        .replace(/^(?:actually|instead)\b/i, "")
        .replace(/[.!?;,\s]/g, "")
    )
      return;
    if (
      /\b(?:from|tomorrow|next|starting|instead|for \d+ days?|\d+ of us)\b/i.test(
        message,
      )
    )
      return;
  }
  return "Added to your travel preferences for review.";
}
