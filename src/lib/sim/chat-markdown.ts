/**
 * Tiny, safe Markdown subset for advisor chat replies.
 *
 * Model text is untrusted, so it is parsed into a plain data tree and rendered
 * as React elements (text becomes React text nodes, which React escapes).
 * No HTML is ever interpreted and nothing uses dangerouslySetInnerHTML.
 *
 * Supported: **bold**, __bold__, *italic*, _italic_, `inline code`,
 * [links](https://...) (https only), paragraphs, single line breaks,
 * numbered and bulleted lists, and # headings (shown as bold lines).
 *
 * Streaming friendly: an unclosed ** / * / ` at the end of the text styles the
 * rest of the text instead of showing stray markers or breaking the layout.
 */
import { createElement, type ReactNode } from "react";
import { isNavTargetId, type NavTargetId } from "./nav-targets.ts";
import type { AdvisorId } from "./advisors.ts";

const ADVISOR_LINK_ALIASES: Record<string, AdvisorId> = {
  stability: "stability",
  marisol: "stability",
  urban: "urban",
  elena: "urban",
  robot: "robot",
  bolt: "robot",
  energy: "energy",
  tomas: "energy",
  "tomás": "energy",
  treasury: "treasury",
  felix: "treasury",
  historian: "historian",
  emilio: "historian",
};

/** `go:advisor-<id or short name>` switches the chat to that colleague. */
export function safeAdvisorLink(raw: string): AdvisorId | null {
  const m = /^go:advisor-([a-záéíóúñ-]+)$/i.exec(raw.trim());
  if (!m) return null;
  return ADVISOR_LINK_ALIASES[m[1]!.toLowerCase()] ?? null;
}

export type MdInline =
  | { type: "text"; text: string }
  | { type: "br" }
  | { type: "code"; text: string }
  | { type: "strong"; children: MdInline[] }
  | { type: "em"; children: MdInline[] }
  | { type: "link"; href: string; children: MdInline[] }
  | { type: "nav"; target: NavTargetId; children: MdInline[] }
  | { type: "advisor"; advisor: AdvisorId; children: MdInline[] };

export type MdBlock =
  | { type: "p"; children: MdInline[] }
  | { type: "heading"; children: MdInline[] }
  | { type: "list"; ordered: boolean; start: number; items: MdInline[][] };

const BULLET_RE = /^\s{0,6}[-*+•]\s+(.*)$/;
const ORDERED_RE = /^\s{0,6}(\d{1,3})[.)]\s+(.*)$/;
const HEADING_RE = /^\s{0,3}#{1,6}\s+(.*?)\s*#*\s*$/;
const HR_RE = /^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/;

/** Only registered `go:<id>` in-game navigation targets are clickable; unknown IDs render as plain text. */
export function safeNavTarget(raw: string): NavTargetId | null {
  const m = /^go:([a-z0-9][a-z0-9.-]*)$/i.exec(raw.trim());
  if (!m) return null;
  const id = m[1]!.toLowerCase();
  return isNavTargetId(id) ? id : null;
}

/** Only https links are clickable; anything else is shown as plain text. */
export function safeHttpsHref(raw: string): string | null {
  const href = raw.trim();
  if (!/^https:\/\/[^\s]+$/i.test(href)) return null;
  try {
    const url = new URL(href);
    if (url.protocol !== "https:") return null;
  } catch {
    return null;
  }
  return href;
}

function isWordChar(ch: string | undefined): boolean {
  return !!ch && /[\p{L}\p{N}]/u.test(ch);
}

/** Find the closing marker, skipping escaped characters and code spans. */
function findClose(src: string, from: number, marker: string): number {
  let i = from;
  while (i < src.length) {
    const ch = src[i];
    if (ch === "\\") {
      i += 2;
      continue;
    }
    if (src.startsWith(marker, i)) {
      // Don't treat the first half of a longer run as a close for "*".
      if (marker === "*" && src[i + 1] === "*") {
        i += 2;
        continue;
      }
      if (marker === "_" && src[i + 1] === "_") {
        i += 2;
        continue;
      }
      return i;
    }
    i += 1;
  }
  return -1;
}

export function parseInline(src: string, depth = 0): MdInline[] {
  const out: MdInline[] = [];
  let buf = "";
  const flush = () => {
    if (buf) out.push({ type: "text", text: buf });
    buf = "";
  };
  let i = 0;
  while (i < src.length) {
    const ch = src[i];

    if (ch === "\\" && i + 1 < src.length && /[\\`*_{}\[\]()#+\-.!~>]/.test(src[i + 1])) {
      buf += src[i + 1];
      i += 2;
      continue;
    }

    if (ch === "\n") {
      flush();
      out.push({ type: "br" });
      i += 1;
      continue;
    }

    if (ch === "`") {
      const close = src.indexOf("`", i + 1);
      flush();
      if (close === -1) {
        // Unclosed code span (mid-stream): style the rest.
        out.push({ type: "code", text: src.slice(i + 1) });
        return out;
      }
      out.push({ type: "code", text: src.slice(i + 1, close) });
      i = close + 1;
      continue;
    }

    if (depth < 4 && (src.startsWith("**", i) || src.startsWith("__", i))) {
      const marker = src.slice(i, i + 2);
      const close = findClose(src, i + 2, marker);
      const inner = close === -1 ? src.slice(i + 2) : src.slice(i + 2, close);
      if (inner.trim() === "" && close !== -1) {
        buf += marker + inner;
        i = close + 2;
        continue;
      }
      flush();
      if (inner) out.push({ type: "strong", children: parseInline(inner, depth + 1) });
      if (close === -1) return out;
      i = close + 2;
      continue;
    }

    if (depth < 4 && (ch === "*" || ch === "_")) {
      const prev = src[i - 1];
      const next = src[i + 1];
      const opensOk =
        next !== undefined && !/\s/.test(next) && next !== ch && !(ch === "_" && isWordChar(prev));
      if (opensOk) {
        let close = findClose(src, i + 1, ch);
        // A closing "_" must not sit inside a word (snake_case).
        while (ch === "_" && close !== -1 && isWordChar(src[close + 1])) {
          close = findClose(src, close + 1, ch);
        }
        if (close !== -1 && /\s/.test(src[close - 1])) close = -1;
        if (close !== -1) {
          flush();
          out.push({ type: "em", children: parseInline(src.slice(i + 1, close), depth + 1) });
          i = close + 1;
          continue;
        }
        // Unclosed italic at the very end of a streaming chunk: if the marker is
        // followed by text and there is no later matching marker, style the rest.
        if (close === -1 && !src.slice(i + 1).includes(ch) && next !== undefined) {
          flush();
          out.push({ type: "em", children: parseInline(src.slice(i + 1), depth + 1) });
          return out;
        }
      }
      buf += ch;
      i += 1;
      continue;
    }

    if (ch === "[" && depth < 4) {
      const labelEnd = src.indexOf("]", i + 1);
      if (labelEnd !== -1 && src[labelEnd + 1] === "(") {
        let hrefEnd = src.indexOf(")", labelEnd + 2);
        if (hrefEnd !== -1) {
          // Allow balanced parentheses inside the destination, e.g. javascript:alert(1).
          let depthParen = 0;
          for (let k = labelEnd + 2; k < src.length; k += 1) {
            if (src[k] === "(") depthParen += 1;
            else if (src[k] === ")") {
              if (depthParen === 0) {
                hrefEnd = k;
                break;
              }
              depthParen -= 1;
            } else if (src[k] === "\n") {
              break;
            }
          }
          const label = src.slice(i + 1, labelEnd);
          const rawDest = src.slice(labelEnd + 2, hrefEnd);
          const advisor = safeAdvisorLink(rawDest);
          const nav = advisor ? null : safeNavTarget(rawDest);
          const href = nav || advisor ? null : safeHttpsHref(rawDest);
          flush();
          if (advisor) {
            out.push({ type: "advisor", advisor, children: parseInline(label, depth + 1) });
          } else if (nav) {
            out.push({ type: "nav", target: nav, children: parseInline(label, depth + 1) });
          } else if (href) {
            out.push({ type: "link", href, children: parseInline(label, depth + 1) });
          } else {
            out.push(...parseInline(label, depth + 1));
          }
          i = hrefEnd + 1;
          continue;
        }
      }
    }

    buf += ch;
    i += 1;
  }
  flush();
  return out;
}

export function parseMarkdown(src: string): MdBlock[] {
  const lines = src.replace(/\r\n?/g, "\n").split("\n");
  const blocks: MdBlock[] = [];
  let para: string[] = [];
  let list: { ordered: boolean; start: number; items: string[] } | null = null;
  let inFence = false;

  const flushPara = () => {
    if (para.length) blocks.push({ type: "p", children: parseInline(para.join("\n")) });
    para = [];
  };
  const flushList = () => {
    if (list) {
      blocks.push({
        type: "list",
        ordered: list.ordered,
        start: list.start,
        items: list.items.map((item) => parseInline(item)),
      });
    }
    list = null;
  };

  for (const line of lines) {
    if (/^\s*```/.test(line)) {
      // Code fences: drop the fence line itself, keep the content as plain text.
      flushPara();
      flushList();
      inFence = !inFence;
      continue;
    }
    if (inFence) {
      para.push(line);
      continue;
    }
    if (line.trim() === "") {
      flushPara();
      flushList();
      continue;
    }
    if (HR_RE.test(line)) {
      flushPara();
      flushList();
      continue;
    }
    const heading = HEADING_RE.exec(line);
    if (heading) {
      flushPara();
      flushList();
      blocks.push({ type: "heading", children: parseInline(heading[1]) });
      continue;
    }
    const ordered = ORDERED_RE.exec(line);
    const bullet = ordered ? null : BULLET_RE.exec(line);
    if (ordered || bullet) {
      flushPara();
      const isOrdered = !!ordered;
      if (!list || list.ordered !== isOrdered) {
        flushList();
        list = { ordered: isOrdered, start: ordered ? Number(ordered[1]) || 1 : 1, items: [] };
      }
      list.items.push(ordered ? ordered[2] : bullet![1]);
      continue;
    }
    if (list && /^\s{2,}\S/.test(line)) {
      // Indented continuation of the previous list item.
      list.items[list.items.length - 1] += "\n" + line.trim();
      continue;
    }
    flushList();
    para.push(line);
  }
  flushPara();
  flushList();
  return blocks;
}

function renderInline(nodes: MdInline[], keyPrefix: string, onNavigate?: (target: NavTargetId) => void, onAskAdvisor?: (advisor: AdvisorId) => void, advisorFaces?: Partial<Record<AdvisorId, string>>): ReactNode[] {
  return nodes.map((node, idx) => {
    const key = keyPrefix + "-" + idx;
    switch (node.type) {
      case "text":
        return node.text;
      case "br":
        return createElement("br", { key });
      case "code":
        return createElement(
          "code",
          { key, className: "rounded bg-white/10 px-1 py-0.5 font-mono text-[0.85em]" },
          node.text,
        );
      case "strong":
        return createElement("strong", { key, className: "font-semibold text-foreground" }, renderInline(node.children, key, onNavigate, onAskAdvisor, advisorFaces));
      case "em":
        return createElement("em", { key }, renderInline(node.children, key, onNavigate, onAskAdvisor, advisorFaces));
      case "link":
        return createElement(
          "a",
          {
            key,
            href: node.href,
            target: "_blank",
            rel: "noopener noreferrer",
            className: "underline decoration-accent/60 underline-offset-2",
          },
          renderInline(node.children, key, onNavigate, onAskAdvisor, advisorFaces),
        );
      case "advisor": {
        const face = advisorFaces?.[node.advisor];
        return createElement(
          "button",
          {
            key,
            type: "button",
            "data-advisor-link": node.advisor,
            onClick: () => onAskAdvisor?.(node.advisor),
            className:
              "inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-semibold text-[#fde68a] bg-[#f59e0b]/20 border border-[#fbbf24]/60 hover:bg-[#f59e0b]/35 hover:text-[#fff3c4] transition-colors cursor-pointer align-middle text-left",
          },
          face
            ? createElement("img", { src: face, alt: "", width: 18, height: 18, className: "size-[18px] rounded-full object-cover" })
            : null,
          renderInline(node.children, key, onNavigate, onAskAdvisor, advisorFaces),
          createElement("span", { "aria-hidden": "true" }, "→"),
        );
      }
      case "nav":
        return createElement(
          "button",
          {
            key,
            type: "button",
            "data-nav-link": node.target,
            onClick: () => onNavigate?.(node.target),
            className:
              "inline rounded px-1.5 py-0.5 font-semibold text-[#7effa8] bg-[#22c55e]/20 border border-[#4ade80]/45 underline decoration-[#4ade80]/70 underline-offset-2 hover:bg-[#22c55e]/30 hover:text-[#b4ffd0] transition-colors cursor-pointer align-baseline text-left",
          },
          renderInline(node.children, key, onNavigate, onAskAdvisor, advisorFaces),
        );
    }
  });
}

/** Render advisor reply Markdown as React elements (safe: no raw HTML). */
export function MarkdownText({
  text,
  onNavigate,
  onAskAdvisor,
  advisorFaces,
}: {
  text: string;
  onNavigate?: (target: NavTargetId) => void;
  onAskAdvisor?: (advisor: AdvisorId) => void;
  advisorFaces?: Partial<Record<AdvisorId, string>>;
}): ReactNode {
  const blocks = parseMarkdown(text);
  return createElement(
    "div",
    { className: "chat-md flex flex-col gap-2 break-words" },
    blocks.map((block, idx) => {
      const key = "b" + idx;
      if (block.type === "heading") {
        return createElement(
          "p",
          { key, className: "font-semibold text-foreground" },
          renderInline(block.children, key, onNavigate, onAskAdvisor, advisorFaces),
        );
      }
      if (block.type === "list") {
        const tag = block.ordered ? "ol" : "ul";
        return createElement(
          tag,
          {
            key,
            start: block.ordered && block.start !== 1 ? block.start : undefined,
            className:
              (block.ordered ? "list-decimal" : "list-disc") +
              " flex flex-col gap-1 pl-5 marker:text-muted-foreground",
          },
          block.items.map((item, j) =>
            createElement("li", { key: key + "-" + j, className: "pl-0.5" }, renderInline(item, key + "-" + j, onNavigate, onAskAdvisor, advisorFaces)),
          ),
        );
      }
      return createElement("p", { key }, renderInline(block.children, key, onNavigate, onAskAdvisor, advisorFaces));
    }),
  );
}

