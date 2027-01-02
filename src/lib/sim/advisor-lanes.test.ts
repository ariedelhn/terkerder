import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MarkdownText, parseInline, safeAdvisorLink } from "./chat-markdown.ts";
import { enforceAdvisorLane, isNavTargetInLane, ownerOfNavTarget } from "./advisor-lanes.ts";
import { buildAdvisorSystemPrompt, ADVISOR_ORDER } from "./advisor-ai.ts";
import { openingState } from "./engine.ts";
import { linkifyAdvisorTip } from "./advisor-tip-links.ts";

const html = (text: string) => renderToStaticMarkup(createElement(MarkdownText, { text }));

test("advisor referral links parse by id and by short name", () => {
  assert.equal(safeAdvisorLink("go:advisor-treasury"), "treasury");
  assert.equal(safeAdvisorLink("go:advisor-felix"), "treasury");
  assert.equal(safeAdvisorLink("go:advisor-emilio"), "historian");
  assert.equal(safeAdvisorLink("go:advisor-bolt"), "robot");
  assert.equal(safeAdvisorLink("GO:advisor-Tomás"), "energy");
  assert.equal(safeAdvisorLink("go:advisor-nobody"), null);
  assert.equal(safeAdvisorLink("go:policy.stipend"), null);
  const nodes = parseInline("Ask [Felix](go:advisor-felix) about taxes.");
  assert.equal(nodes[1]?.type, "advisor");
});

test("advisor referral renders as a distinct button, unknown advisor stays text", () => {
  const out = html("That is [Ask Felix](go:advisor-treasury)'s call.");
  assert.match(out, /<button[^>]*data-advisor-link="treasury"/);
  assert.match(out, /Ask Felix/);
  assert.doesNotMatch(out, /data-nav-link/);
  const bad = html("[Ask Nobody](go:advisor-nobody)");
  assert.doesNotMatch(bad, /<button/);
  assert.match(bad, /Ask Nobody/);
});

test("ordinary go: links still render as navigation buttons", () => {
  const out = html("Open [Books](go:books).");
  assert.match(out, /data-nav-link="books"/);
});

test("Emilio's out-of-lane action links become referrals to the owner", () => {
  const reply =
    "Next year looks tight. See [Income tax](go:policy.income-tax), [Industry taxes](go:policy.industry-tax), [Public hiring for displaced workers](go:policy.public-hiring), [Policy Panel](go:policy), [Books Panel](go:books), [Books: Expenses](go:books.expenses), [Books: Income](go:books.income), and the [Chronicle](go:chronicle).";
  const out = enforceAdvisorLane("historian", reply);
  assert.match(out, /\[Ask Felix\]\(go:advisor-treasury\)/);
  assert.match(out, /\[Ask Bolt\]\(go:advisor-robot\)/);
  assert.doesNotMatch(out, /go:policy/);
  assert.doesNotMatch(out, /go:books/);
  assert.match(out, /\[Chronicle\]\(go:chronicle\)/);
});

test("links inside an advisor's own lane are kept", () => {
  const felix = "Check [Income tax](go:policy.income-tax) and [Books: Income](go:books.income).";
  assert.equal(enforceAdvisorLane("treasury", felix), felix);
  const bolt = "Try [Public hiring for displaced workers](go:policy.public-hiring).";
  assert.equal(enforceAdvisorLane("robot", bolt), bolt);
  assert.equal(isNavTargetInLane("historian", "charts.treasury"), true);
  assert.equal(isNavTargetInLane("historian", "policy.income-tax"), false);
  assert.equal(ownerOfNavTarget("policy.public-hiring"), "robot");
  assert.equal(ownerOfNavTarget("city.power.wind"), "energy");
});

test("existing advisor referrals are not rewritten", () => {
  const t = "Ask [Ask Felix](go:advisor-treasury).";
  assert.equal(enforceAdvisorLane("historian", t), t);
});

test("rule-based tips keep their go: links", () => {
  const tip = linkifyAdvisorTip("Review the Jobless stipend and the Books.");
  assert.match(tip, /go:/);
});

test("every advisor prompt defines lanes and referral links", () => {
  const ledger = openingState();
  for (const id of ADVISOR_ORDER) {
    const prompt = buildAdvisorSystemPrompt(id, ledger);
    assert.match(prompt, /STAY IN YOUR LANE/);
    assert.match(prompt, /go:advisor-treasury/);
    assert.match(prompt, /YOUR ALLOWED ACTION LINK IDS/);
  }
  const emilio = buildAdvisorSystemPrompt("historian", ledger);
  assert.match(emilio, /Emilio \(YOU\)/);
});
