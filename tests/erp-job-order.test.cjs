// Run: node --test tests/*.test.cjs
const test = require("node:test");
const assert = require("node:assert/strict");
const { parseIst, classify, orderRows } = require("../erp-job-order.js");

// 20 Nov 2026, 12:00 IST.
const NOW = Date.UTC(2026, 10, 20, 6, 30);
const row = (company, apply, start, end) => ({ companyname: company, apply, resumedeadline_st: start, resumedeadline: end });

test("reads ERP's grid times as IST", () => {
  assert.equal(parseIst("2026-11-20 18:00"), Date.UTC(2026, 10, 20, 12, 30));
  assert.equal(parseIst("20-11-2026 18:00"), Date.UTC(2026, 10, 20, 12, 30));
  assert.equal(parseIst(" "), null);
});

test("says where each job stands, and which unapplied ones close within a day", () => {
  const at = (apply, start, end) => classify({ applied: apply, start, end }, NOW);
  assert.deepEqual(
    [
      at("", "2026-11-18 10:00", "2026-11-20 18:00"),
      at("", "2026-11-18 10:00", "2026-11-25 18:00"),
      at("Y", "2026-11-18 10:00", "2026-11-20 18:00"),
      at("", "2026-11-22 10:00", "2026-11-24 18:00"),
      at("Y", "2026-11-10 10:00", "2026-11-12 18:00"),
      at("", "", " "),
    ].map((i) => [i.state, i.urgent]),
    [
      ["open", true],
      ["open", false],
      ["applied", false],
      ["upcoming", false],
      ["closed", false],
      ["unknown", false],
    ],
  );
});

test("puts open jobs not applied to first, closing soonest, then open applied ones, then later ones, then closed", () => {
  const rows = [
    row("Closed A", "Y", "2026-11-01 10:00", "2026-11-05 18:00"),
    row("Applied, closes Sat", "Y", "2026-11-18 10:00", "2026-11-21 18:00"),
    row("Not applied, closes next week", "", "2026-11-18 10:00", "2026-11-26 18:00"),
    row("Opens Sunday", "", "2026-11-22 10:00", "2026-11-24 18:00"),
    row("Applied, closes today", "Y", "2026-11-18 10:00", "2026-11-20 18:00"),
    row("Not applied, closes today", " ", "2026-11-19 10:00", "2026-11-20 18:00"),
    row("Closed B, more recently", "", "2026-11-10 10:00", "2026-11-15 18:00"),
  ];
  assert.deepEqual(
    orderRows(rows, NOW).map((r) => r.companyname),
    [
      "Not applied, closes today",
      "Not applied, closes next week",
      "Applied, closes today",
      "Applied, closes Sat",
      "Opens Sunday",
      "Closed B, more recently",
      "Closed A",
    ],
  );
});

test("keeps ERP's order between jobs that close at the same time", () => {
  const rows = [row("First", "", "2026-11-18 10:00", "2026-11-20 18:00"), row("Second", "", "2026-11-18 10:00", "2026-11-20 18:00")];
  assert.deepEqual(orderRows(rows, NOW).map((r) => r.companyname), ["First", "Second"]);
});
