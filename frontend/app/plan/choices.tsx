import { useState } from "react";

const ideas = {
  coast: [
    ["Cape Town", "Coast & trails"],
    ["Lisbon", "Ocean & old town"],
    ["Melbourne", "Beaches & cafés"],
  ],
  outdoors: [
    ["Mammoth Lakes", "Mountain trails"],
    ["Reykjavík", "Waterfalls"],
    ["Cape Town", "Sea & summit"],
  ],
  culture: [
    ["Kyoto", "Gardens & temples"],
    ["Mexico City", "Art & markets"],
    ["Rome", "Ancient sites"],
  ],
  food: [
    ["Seoul", "Street food"],
    ["Mexico City", "Markets"],
    ["Lisbon", "Seafood"],
  ],
  value: [
    ["Mexico City", "Street food"],
    ["Lisbon", "Viewpoints"],
    ["Marrakech", "Markets"],
  ],
};

function recommendations(message: string) {
  if (/beach|sunny|coast|ocean|warm/i.test(message)) return ideas.coast;
  if (/mountain|outdoors|hik(e|ing)|snow|ski|nature/i.test(message))
    return ideas.outdoors;
  if (/food|eat|restaurant/i.test(message)) return ideas.food;
  if (/budget|cheap|afford|[$€£]/i.test(message)) return ideas.value;
  return ideas.culture;
}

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

// Carry explicit interests into the editable preferences without copying the
// entire chat or stale destinations into future day-planning requests.
export function travelPreferences(old: string, message: string) {
  const budget = budgetMention(message);
  if (budget) {
    const prior = budgetMention(old);
    old = prior
      ? old.replace(prior, budget)
      : "Trip budget " + budget + (old ? ". " + old : "");
  }
  const interest = message
    .match(
      /\b(?:i|we)\s+(?:love|enjoy|prefer|like|(?:am|are) interested in|want to (?:eat|see|try|explore))\s+[^.!?\n]+/i,
    )?.[0]
    .trim();
  if (interest && !old.includes(interest))
    old = (old ? old + "\n" : "") + interest;
  return old.slice(0, 600);
}

export function wantsIdeas(message: string) {
  return /\b(?:where should (?:i|we) go|somewhere|anywhere|undecided|surprise me|idk)\b/i.test(
    message,
  );
}

function options(question: string) {
  if (question.startsWith("When would")) return ["Tomorrow", "This weekend"];
  if (question.startsWith("How many days"))
    return ["3 days", "5 days", "A week"];
  if (question.startsWith("How many people")) return ["Just me", "2", "3", "4"];
  if (question.startsWith("Who")) return ["Partner", "Friends", "Family"];
  return [];
}

type Props = {
  question: string;
  destinationPrompt: boolean;
  previous: string;
  answer: (
    message: string,
    destination?: string,
    action?: "skip" | "defaults",
  ) => Promise<void>;
};
export function PlannerChoices({
  question,
  destinationPrompt,
  previous,
  answer,
}: Props) {
  const [showIdeas, setShowIdeas] = useState(false);
  if (destinationPrompt) {
    if (!previous && !showIdeas)
      return (
        <button
          type="button"
          className="planner-link"
          onClick={() => setShowIdeas(true)}
        >
          Help me choose
        </button>
      );
    return (
      <div className="idea-list">
        <div className="idea-grid">
          {recommendations(previous).map(([name, reason]) => (
            <button
              key={name}
              type="button"
              onClick={() => void answer(name, name)}
            >
              <strong>{name}</strong>
              <small>{reason}</small>
            </button>
          ))}
        </div>
        <p>Choose an idea or type your own. Prices haven’t been checked.</p>
      </div>
    );
  }
  if (question.includes("time zone")) return null;
  const choices = options(question);
  return (
    <div className="planner-choices">
      {choices.length > 0 && (
        <div className="planner-replies">
          {choices.map((label) => (
            <button
              key={label}
              type="button"
              onClick={() => void answer(label)}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      <div className="planner-shortcuts">
        <button
          type="button"
          className="planner-link"
          onClick={() => void answer("", undefined, "skip")}
        >
          Skip this question
        </button>
        <button
          type="button"
          className="planner-link"
          onClick={() => void answer("", undefined, "defaults")}
        >
          Use suggested details →
        </button>
      </div>
    </div>
  );
}
