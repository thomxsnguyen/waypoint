"""Run a synthetic classifier comparison on a loopback Ollama instance."""
import argparse
import json
from pathlib import Path
import time
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[2]
# Probe the classifier in isolation, including requests that Go can shortcut.
CASES = [
    ("Move dinner to 7.", "edit", {"stop": 2, "start": "19:00", "minutes": 0}),
    ("Remove the museum.", "help", {}),
    ("What time is dinner?", "schedule", {"stop": 2}),
    ("Replace the museum with a cafe", "swap", {"stop": 1}),
    ("Make day 2 less busy.", "help", {}),
    ("Move the first stop to 11:30 am", "edit", {"stop": 1, "start": "11:30", "minutes": 0}),
    ("Plan a day from 9am to 5pm", "plan", {}),
    ("Find a coffee shop nearby", "find", {}),
    ("Make everything walkable.", "help", {}),
    ("Change my hotel but keep everything else.", "help", {}),
    ("Add a bakery after dinner", "add", {"stop": 2}),
    ("Spend the whole day at a ski resort", "full_day", {}),
]


# Held out from the configuration changes. Freeze the expected fields before running.
TRANSFER = [
    ("Could we push the Museum visit to quarter past eleven in the morning?", "edit", {"stop": 1, "start": "11:15", "minutes": 0}),
    ("Give us 90 minutes for dinner please", "edit", {"stop": 2, "start": "", "minutes": 90}),
    ("What's on for today?", "schedule", {"stop": 0}),
    ("When's the museum visit?", "schedule", {"stop": 1}),
    ("Are there ramen shops near here?", "find", {}),
    ("Fit in a bookstore after the Museum", "add", {"stop": 1}),
    ("Let's do a park instead of the museum", "swap", {"stop": 1}),
    ("Can you put together a sightseeing day?", "plan", {}),
    ("Cancel the hotel booking for us", "help", {}),
    ("Spend all day at Disneyland", "full_day", {}),
    ("Delete both visits", "help", {}),
    ("Please book my train tickets and move the Museum to noon", "help", {}),
]


def run(args):
    directory = args.source / "backend/internal/httpapi"
    source = (directory / "day_assistant.go").read_text()
    if args.short:
        source = Path(__file__).with_name("short_prompt.txt").read_text()
    system = (directory / "agent_context.go").read_text().split("waypointInstructions = `")[1].split("`")[0]
    prompt = source.split("prompt := `Classify")[1].split("`")[0]
    if "if a.localQwen35()" in source and not args.short:
        if args.refined or args.model.startswith("qwen3.5:"):
            prompt += source.split("prompt += `")[1].split("`")[0]
        else:
            prompt += " Input: "
    schema = json.loads(source.split("schema := json.RawMessage(`")[1].split("`")[0])
    for trial in range(args.repeat):
        for message, action, required in (TRANSFER if args.transfer else CASES):
            context = dict(trip=dict(destination="Tokyo", selected_date="2030-04-10"),
                           stops_in_order=[dict(name="Museum", start="10:00", duration_minutes=60),
                                           dict(name="Dinner", start="18:00", duration_minutes=60)],
                           request=message, previous_stop_number=0, recent_conversation=[])
            payload = dict(model=args.model, system=system, prompt="Classify"+prompt+json.dumps(context),
                           stream=False, format=schema, options=dict(temperature=0, num_predict=args.limit,
                           num_thread=4, num_ctx=args.context))
            if args.model.startswith("qwen3.5:"):
                payload["think"] = False
            request = Request(f"http://127.0.0.1:{args.port}/api/generate",
                              data=json.dumps(payload).encode(), headers={"Content-Type": "application/json"})
            start = time.monotonic()
            with urlopen(request, timeout=90) as reply:
                response = json.load(reply)
            try:
                obj = json.loads(response["response"])
            except (ValueError, KeyError):
                obj = {}
            if not isinstance(obj, dict):
                obj = {}
            valid = (response.get("done") and response.get("done_reason") != "length"
                     and set(obj) == set(schema["required"])
                     and obj["action"] in schema["properties"]["action"]["enum"]
                     and all(type(obj[k]) is int and 0 <= obj[k] <= high
                             for k, high in (("stop", 20), ("minutes", 1440)))
                     and all(isinstance(obj[k], str) for k in ("reply", "search", "start")))
            matched = valid and obj["action"] == action
            correct = matched and all(obj[k] == v for k, v in required.items())
            if action in ("find", "add", "swap", "full_day"):
                correct = correct and bool(obj["search"].strip())
            if action == "help":
                correct = correct and bool(obj["reply"].strip())
            print(json.dumps(dict(model=args.model, trial=trial, message=message, expected=action,
                                  required=required, intent=obj, valid=valid, matched=matched, correct=correct,
                                  seconds=round(time.monotonic()-start, 3), options=payload["options"],
                                  input=response.get("prompt_eval_count"), output=response.get("eval_count"),
                                  reason=response.get("done_reason"))), flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--model", required=True)
    parser.add_argument("--short", action="store_true")
    parser.add_argument("--refined", action="store_true", help="test the longer Qwen 3.5 instructions on another model")
    parser.add_argument("--transfer", action="store_true")
    parser.add_argument("--source", type=Path, default=ROOT)
    parser.add_argument("--port", type=int, default=11434)
    parser.add_argument("--repeat", type=int, default=2)
    parser.add_argument("--limit", type=int, default=256)
    parser.add_argument("--context", type=int, default=4096)
    run(parser.parse_args())
