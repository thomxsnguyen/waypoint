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

export { budgetMention, plannedUSD, travelPreferences } from "./preferences";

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
