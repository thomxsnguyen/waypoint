// Export portable results and measurements without the binary trace/video payloads.
// Run at the repository root. Repeated trials stay separate from coverage totals.
import { readFileSync, writeFileSync } from "node:fs";

function summarize(run) {
  if (!/^[a-z0-9-]+$/.test(run)) throw new Error("Expected a QA_RUN name");
  const report = JSON.parse(
    readFileSync("qa-evidence/runs/" + run + "/results.json", "utf8"),
  );
  const cases = [],
    diagnostics = {},
    measurements = [];
  function visit(suite, parents = []) {
    const path = [...parents, suite.title];
    for (const spec of suite.specs ?? []) {
      for (const test of spec.tests) {
        const result = test.results.at(-1);
        const scenario = [...path, spec.title].join(" › ");
        const browser = test.projectName;
        cases.push({
          scenario,
          browser,
          status: result.status,
          ms: result.duration,
        });
        for (const attachment of result.attachments) {
          if (!attachment.body || attachment.contentType !== "application/json")
            continue;
          const data = JSON.parse(
            Buffer.from(attachment.body, "base64").toString("utf8"),
          );
          if (attachment.name === "diagnostics") {
            const aggregate = (diagnostics[browser] ??= {
              errors: 0,
              consoleErrors: 0,
              network: 0,
              aborts: 0,
            });
            for (const key of ["errors", "consoleErrors", "network"])
              aggregate[key] += data[key].length;
            aggregate.aborts += data.network.filter((s) =>
              /abort|cancel|interrupted|NS_BINDING/i.test(s),
            ).length;
          } else {
            measurements.push({
              scenario,
              browser,
              metric: attachment.name,
              data,
            });
          }
        }
      }
    }
    for (const child of suite.suites ?? []) visit(child, path);
  }
  for (const suite of report.suites) visit(suite);
  const stats = report.stats;
  const byBrowser = {};
  for (const c of cases) {
    const counts = (byBrowser[c.browser] ??= {});
    counts[c.status] = (counts[c.status] ?? 0) + 1;
  }
  console.log(run, stats, byBrowser, diagnostics);
  writeFileSync(
    "qa-evidence/" + run + ".json",
    JSON.stringify(
      { run, stats, byBrowser, diagnostics, cases, measurements },
      null,
      2,
    ) + "\n",
  );
  if (
    stats.skipped ||
    stats.flaky ||
    stats.unexpected ||
    !stats.expected ||
    report.errors.length
  )
    process.exitCode = 1;
}
for (const run of process.argv.slice(2)) summarize(run);
