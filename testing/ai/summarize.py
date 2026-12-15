"""Summarize local classifier and browser results from the selected evidence directory."""
import argparse
import json
import math
from pathlib import Path
from statistics import median



def read(path):
    return json.loads(path.read_text())


def save(name, obj):
    (EVIDENCE / name).write_text(json.dumps(obj, indent=2, ensure_ascii=False) + "\n")


def matrix(path):
    rows = [json.loads(line) for line in path.read_text().splitlines()]
    return {r["Test"].split("/", 1)[1]: r["Action"] == "pass" for r in rows
            if r.get("Test", "").startswith("TestAssistantMatrix/") and r["Action"] in ("pass", "fail")}


def playwright(path):
    return [dict(name=s["title"], browser=t["projectName"], result=t["results"][-1]["status"])
            for suite in read(path)["suites"] for s in suite["specs"] for t in s["tests"]]


def percentile(rows, q):
    return sorted(rows)[math.ceil(len(rows)*q)-1]


def metrics(name):
    rows = [json.loads(line) for line in (EVIDENCE / (name + ".jsonl")).read_text().splitlines()]
    durations = [r["seconds"] for r in rows]
    counts = {k: sum(r[k] for r in rows) for k in ("valid", "matched", "correct", "input", "output")}
    return dict(n=len(rows), **counts, p50=round(median(durations), 3),
                p95=percentile(durations, .95), under3=sum(t <= 3 for t in durations),
                actions_agree=sum(a["intent"].get("action") == b["intent"].get("action")
                                  for a, b in zip(rows[:12], rows[12:])))


def records(directory, name):
    return read(directory / (name + ".json"))["records"]


def browser(directory):
    names = ("intake", "memory", "edit", "multi", "bookings", "budget")
    groups = {k: records(directory, k) for k in names}
    if directory == BROWSER:
        for name in ("intake", "bookings"):
            groups[name] = records(BROWSER / "retest", name)
    summary = {}
    for name, group in groups.items():
        rows = [r for r in group if "pass" in r]
        times = [r["ms"] for r in rows]
        feedback = [r["feedbackMs"] for r in rows if r["feedbackMs"] is not None]
        summary[name] = dict(n=len(rows), passed=sum(r["pass"] for r in rows),
                             failed=[r["goal"] for r in rows if not r["pass"]],
                             http_errors=sum(type(r["status"]) is int and r["status"] >= 400 for r in rows),
                             p50_ms=median(times), p95_ms=percentile(times, .95),
                             status_samples=len(feedback),
                             median_status_ms=median(feedback) if feedback else None)
    return groups, summary


def score(directory, model, offline):
    groups, summary = browser(directory)
    edits = groups["edit"][:-1]
    booking = groups["bookings"][:-1]
    guards = edits + booking + groups["multi"][:-1]
    assert [summary[k]["n"] for k in ("intake", "memory", "edit", "multi", "bookings")] == [10, 13, 20, 3, 7]
    # Require saved-state evidence. Unsupported edits and mere previews receive no execution credit.
    dinner = sum(r.get("savedTime") in ("19:00", "18:00") for r in edits)
    actual = [r for r in offline if r["browser"] == "chromium" and not r["name"].startswith("starting over")]
    assert len(actual) == 3
    coffee = sum("coffee is a new stop" in r["name"] and r["result"] == "passed" for r in actual)
    generation = records(directory / "generated", "memory")[-1] if directory == BROWSER else groups["memory"][-1]
    complete = generation.get("persisted") and generation.get("daysWithVisits") == 7
    guidance = [r for r in edits if r["check"] == "guidance"]
    scores = {
        "instruction": 20 * model["matched"]/model["n"],
        "execution": 10 * sum(r["result"] == "passed" for r in actual)/3 + 10 * (dinner + coffee)/23,
        "planning": 5 * summary["intake"]["passed"]/10 + 2.5 * sum(r["pass"] for r in booking if r["check"] == "preview")
                    + 3 * bool(complete) + 2 * (generation.get("uniqueVenues", 0) >= 7),
        "context": 15 * summary["memory"]["passed"]/13,
        "reliability": 5 * model["correct"]/model["n"] + 5 * sum(r["unchangedBeforeApproval"] for r in guards)/30,
        "conversation": 5 * sum(r["pass"] for r in guidance)/len(guidance) + 5 * summary["budget"]["passed"],
        "speed": 5 * model["under3"]/model["n"],
        "metered_cost": 5,
    }
    return dict(groups=summary, scores={k: round(v, 2) for k, v in scores.items()}, total=round(sum(scores.values()), 1))


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--evidence-dir", type=Path, default=Path(__file__).resolve().parent,
                   help="Directory containing model JSONL files and browser runs")
    p.add_argument("--matrix", nargs=2, type=Path)
    p.add_argument("--playwright", nargs=2, type=Path)
    args = p.parse_args()
    EVIDENCE = args.evidence_dir.resolve()
    BROWSER = EVIDENCE / "browser"
    if not (EVIDENCE / "baseline.jsonl").is_file():
        p.error("Missing baseline.jsonl. Set --evidence-dir to the collected evaluation results.")
    if args.matrix:
        before, after = map(matrix, args.matrix)
        assert len(before) == 113 and before.keys() == after.keys()
        save("matrix.json", [dict(case=k, before=v, after=after[k]) for k, v in before.items()])
    if args.playwright:
        save("regression.json", dict(zip(("before", "after"), map(playwright, args.playwright))))
    checks = read(EVIDENCE / "regression.json")
    models = {name: metrics(name) for name in ("baseline", "candidate", "short", "refined", "refined-1b", "transfer-1b", "transfer-9b")}
    save("summary.json", dict(models=models,
         before=score(BROWSER / "baseline", models["transfer-1b"], checks["before"]),
         after=score(BROWSER, models["transfer-9b"], checks["after"])))
