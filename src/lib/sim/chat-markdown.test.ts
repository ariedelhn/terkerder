import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MarkdownText, parseMarkdown, safeHttpsHref, safeNavTarget } from "./chat-markdown.ts";

const html = (text: string) => renderToStaticMarkup(createElement(MarkdownText, { text }));

test("bold and italic render as strong and em", () => {
  const out = html("The main cost drivers are **City staff & services** and *income support* plus __Income support__ and _stipend_.");
  assert.match(out, /<strong[^>]*>City staff &amp; services<\/strong>/);
  assert.match(out, /<em>income support<\/em>/);
  assert.match(out, /<strong[^>]*>Income support<\/strong>/);
  assert.match(out, /<em>stipend<\/em>/);
  assert.doesNotMatch(out, /\*\*/);
});

test("numbered list with bold labels renders as ol/li", () => {
  const out = html("I advise:\n\n1. **Rationalize Income Support:** Review stipends.\n2. **Trim staff:** Review payroll.\n3. Raise taxes.");
  assert.match(out, /<ol[^>]*>/);
  assert.equal((out.match(/<li/g) ?? []).length, 3);
  assert.match(out, /<li[^>]*><strong[^>]*>Rationalize Income Support:<\/strong> Review stipends\.<\/li>/);
  assert.doesNotMatch(out, /1\. /);
});

test("numbered list keeps a non-1 start", () => {
  const out = html("3. Third\n4. Fourth");
  assert.match(out, /<ol[^>]*start="3"/);
});

test("bulleted lists render as ul/li", () => {
  const out = html("- Cut the stipend\n- Pause dividends\n* Review staff");
  assert.match(out, /<ul[^>]*>/);
  assert.equal((out.match(/<li/g) ?? []).length, 3);
});

test("paragraphs and single line breaks", () => {
  const out = html("First line\nsecond line\n\nNew paragraph");
  assert.equal((out.match(/<p>/g) ?? []).length, 2);
  assert.match(out, /First line<br\/>second line/);
});

test("inline code and headings", () => {
  const out = html("## Recommendations\nOpen the `Policy` panel.");
  assert.match(out, /<p class="font-semibold[^"]*">Recommendations<\/p>/);
  assert.match(out, /<code[^>]*>Policy<\/code>/);
  assert.doesNotMatch(out, /##/);
});

test("XSS attempt renders as escaped text", () => {
  const out = html('<img src=x onerror=alert(1)> and <script>alert(2)</script> and **<b onclick="x()">bold</b>**');
  assert.doesNotMatch(out, /<img/);
  assert.doesNotMatch(out, /<script/);
  assert.doesNotMatch(out, /<b /);
  assert.match(out, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.match(out, /&lt;script&gt;alert\(2\)&lt;\/script&gt;/);
});

test("links: https only, open safely; others become plain text", () => {
  const ok = html("See [the guide](https://example.com/guide).");
  assert.match(ok, /<a href="https:\/\/example\.com\/guide" target="_blank" rel="noopener noreferrer"/);
  for (const bad of ["javascript:alert(1)", "http://example.com", "data:text/html,hi", "HTTPS:/\\evil"]) {
    const out = html("Click [here](" + bad + ") now");
    assert.doesNotMatch(out, /<a /, bad);
    assert.match(out, /Click here now/, bad);
  }
  assert.equal(safeHttpsHref("https://ok.example"), "https://ok.example");
  assert.equal(safeHttpsHref(" javascript:alert(1)"), null);
});

test("streaming: unclosed markers do not show stray asterisks or break", () => {
  const partial = html("We closed last year with **a net deficit of −83.4");
  assert.match(partial, /<strong[^>]*>a net deficit of −83.4<\/strong>/);
  assert.doesNotMatch(partial, /\*\*/);
  const justMarker = html("Costs are **");
  assert.doesNotMatch(justMarker, /\*\*/);
  const code = html("Open the `Pol");
  assert.match(code, /<code[^>]*>Pol<\/code>/);
  const listStart = html("Actions:\n\n1. **Rationalize");
  assert.match(listStart, /<ol[^>]*><li[^>]*><strong[^>]*>Rationalize<\/strong>/);
  // Every prefix of a full reply parses and renders without throwing.
  const full = "Governor, **look** at the ledger.\n\n1. **One:** a\n2. *Two* b\n\n- x\n- y\n\nDone `ok`.";
  for (let n = 0; n <= full.length; n += 1) {
    assert.doesNotThrow(() => html(full.slice(0, n)));
  }
});

test("literal asterisks used as math stay literal", () => {
  const out = html("2 * 3 * 4 = 24 and snake_case_name");
  assert.match(out, /2 \* 3 \* 4 = 24 and snake_case_name/);
  assert.doesNotMatch(out, /<em>/);
});

test("parseMarkdown block structure", () => {
  const blocks = parseMarkdown("Intro\n\n1. a\n2. b\n\n# Title");
  assert.deepEqual(blocks.map((b) => b.type), ["p", "list", "heading"]);
});

test("valid go: links render as styled in-game link buttons with data-nav-link", () => {
  const out = html(
    "1. **Prune Income Support:** [Lower the Unemployed stipend](go:policy.stipend) or turn off the [Universal dividend](go:policy.dividend) in the [Policy Panel](go:policy).",
  );
  assert.match(out, /<button[^>]*type="button"[^>]*data-nav-link="policy\.stipend"[^>]*>Lower the Unemployed stipend<\/button>/);
  assert.match(out, /<button[^>]*type="button"[^>]*data-nav-link="policy\.dividend"[^>]*>Universal dividend<\/button>/);
  assert.match(out, /<button[^>]*type="button"[^>]*data-nav-link="policy"[^>]*>Policy Panel<\/button>/);
  assert.equal(safeNavTarget("go:policy.stipend"), "policy.stipend");
  assert.equal(safeNavTarget("  GO:Policy.Dividend  "), "policy.dividend");
});

test("unknown go: ids render as plain text, never broken links", () => {
  const out = html("Open [Secret Cheat Panel](go:policy.does-not-exist) or [Nowhere](go:fake.id).");
  assert.doesNotMatch(out, /<button/);
  assert.doesNotMatch(out, /<a /);
  assert.match(out, /Secret Cheat Panel/);
  assert.match(out, /Nowhere/);
  assert.equal(safeNavTarget("go:policy.does-not-exist"), null);
});

test("XSS and unsafe schemes in go: or other links are blocked", () => {
  const samples = [
    "[x](go:javascript:alert(1))",
    '[x](go:policy" onclick="alert(1))',
    "[x](javascript:alert(1))",
    "[x](data:text/html,<script>alert(1)</script>)",
    "[x](http://evil.example/phish)",
  ];
  for (const s of samples) {
    const out = html(s);
    assert.doesNotMatch(out, /<button/, `Should not render button for ${s}`);
    assert.doesNotMatch(out, /<a /, `Should not render anchor for ${s}`);
    assert.doesNotMatch(out, /<script/, `Should not render script for ${s}`);
    assert.doesNotMatch(out, /onclick=/, `Should not render onclick for ${s}`);
  }
  // https links continue to work
  const safe = html("Read [docs](https://example.com/guide).");
  assert.match(safe, /<a[^>]*href="https:\/\/example\.com\/guide"[^>]*>docs<\/a>/);
});
