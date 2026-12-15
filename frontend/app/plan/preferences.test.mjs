// Run with node --test app/plan/preferences.test.mjs from frontend.
import assert from "node:assert/strict";
import test from "node:test";
import { draftReply, plannedUSD, travelPreferences } from "./preferences.ts";

test("group constraints stay in the editable draft, independent of party size", () => {
  let draft = "";
  for (const statement of [
    "Our total budget is $4000.",
    "We don't like museums.",
    "We prefer public transportation.",
    "We want to sleep in every morning.",
    "One of us is vegetarian.",
    "Make day 3 cheaper.",
    "Can you add more food places?",
  ]) {
    assert.ok(draftReply(statement, draft, 4));
    draft = travelPreferences(draft, statement);
  }
  assert.equal(plannedUSD(draft), 400000);
  assert.match(draft, /don't like museums/);
  assert.match(draft, /public transportation/);
  assert.match(draft, /sleep in every morning/);
  assert.match(draft, /One of us is vegetarian/);
  assert.match(draft, /day 3 cheaper/);
  assert.match(draft, /more food places/);
  assert.match(
    draftReply("What was our budget again?", draft, 4),
    /\$1,000\.00 each/,
  );
  assert.match(
    draftReply("Recalculate everything.", draft, 3),
    /\$1,333\.33 each/,
  );
  assert.match(draftReply("What was our budget again?", "", 3), /haven’t set/);
  assert.equal(
    draftReply("Actually there's only 3 of us now.", draft, 4),
    undefined,
  );
});

test("mixed prompts preserve declared preferences without copying unrelated messages", () => {
  const draft = travelPreferences(
    "",
    "Book an affordable holiday in Madrid without a rental car. My booking code is PRIVATE. We love art. One of us is vegan.",
  );
  assert.match(draft, /affordable holiday/);
  assert.match(draft, /without a rental car/);
  assert.match(draft, /We love art/);
  assert.match(draft, /One of us is vegan/);
  assert.doesNotMatch(draft, /Madrid|booking|PRIVATE/);
  assert.equal(
    draftReply("We like parks. Start tomorrow.", draft, 2),
    undefined,
  );
  const climate = travelPreferences(
    "",
    "I want a relaxing vacation somewhere warm.",
  );
  assert.match(climate, /relaxing vacation/);
  assert.match(climate, /somewhere warm/);
});

test("corrections replace previous opinions and totals without turning rates into totals", () => {
  let draft = travelPreferences(
    "",
    "We hate museums. I love parks. My budget is $900.",
  );
  draft = travelPreferences(draft, "Actually, we love museums.");
  draft = travelPreferences(draft, "I love parks.");
  draft = travelPreferences(draft, "Actually our total budget is $2,222.25.");
  assert.doesNotMatch(draft, /hate museums|\$900/);
  assert.match(draft, /we love museums/);
  assert.equal(draft.match(/I love parks/g).length, 1);
  assert.equal(plannedUSD(draft), 222225);
  assert.equal(travelPreferences(draft, "Budget $85 per person."), draft);
});
