function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function renderInline(raw: string): string {
  let s = escapeHtml(raw);
  // Inline code first (protect contents)
  const codes: string[] = [];
  s = s.replace(/`([^`]+)`/g, (_, code) => {
    const idx = codes.length;
    codes.push(`<code class="rounded bg-white/[0.08] px-1.5 py-0.5 font-mono text-[0.85em] text-[#FF8A5C]">${code}</code>`);
    return `@@CODE${idx}@@`;
  });
  // Links [text](https://...)
  s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, label, href) => {
    return `<a href="${href}" target="_blank" rel="noopener noreferrer" class="text-[#FF5A1F] underline underline-offset-4 hover:text-[#ff7a49]">${label}</a>`;
  });
  // Bold + italic
  s = s.replace(/\*\*\*([^*]+)\*\*\*/g, "<strong><em>$1</em></strong>");
  s = s.replace(/\*\*([^*]+)\*\*/g, "<strong class=\"text-white font-semibold\">$1</strong>");
  s = s.replace(/__([^_]+)__/g, "<strong class=\"text-white font-semibold\">$1</strong>");
  s = s.replace(/\*([^*]+)\*/g, "<em class=\"italic text-zinc-200\">$1</em>");
  s = s.replace(/~~([^~]+)~~/g, "<del class=\"line-through text-zinc-500\">$1</del>");
  // Restore code spans
  s = s.replace(/@@CODE(\d+)@@/g, (_, i) => codes[Number(i)] || "");
  return s;
}

export function renderMarkdown(md: string): string {
  const lines = md.replace(/\r\n/g, "\n").split("\n");
  const out: string[] = [];
  let inCode = false;
  let codeLang = "";
  let codeLines: string[] = [];
  let inList: "ul" | "ol" | null = null;
  let inTable = false;

  const closeList = () => {
    if (inList) {
      out.push(inList === "ul" ? "</ul>" : "</ol>");
      inList = null;
    }
  };
  const closeTable = () => {
    if (inTable) {
      out.push("</tbody></table></div>");
      inTable = false;
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    // Fenced code blocks
    const fence = line.match(/^```(\w*)\s*$/);
    if (fence) {
      if (!inCode) {
        closeList();
        closeTable();
        inCode = true;
        codeLang = fence[1] || "";
        codeLines = [];
      } else {
        const langBadge = codeLang
          ? `<div class="px-3 py-1 border-b border-white/[0.06] font-mono text-[10px] uppercase text-zinc-500">${escapeHtml(codeLang)}</div>`
          : "";
        out.push(
          `<div class="my-3 rounded-lg border border-white/[0.08] bg-[#09090b] overflow-hidden">${langBadge}<pre class="p-3 overflow-x-auto font-mono text-xs text-zinc-200 leading-relaxed"><code>${escapeHtml(codeLines.join("\n"))}</code></pre></div>`
        );
        inCode = false;
        codeLang = "";
      }
      continue;
    }
    if (inCode) {
      codeLines.push(line);
      continue;
    }

    const trimmed = line.trim();
    if (!trimmed) {
      closeList();
      closeTable();
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      closeList();
      closeTable();
      out.push('<hr class="my-5 border-white/10" />');
      continue;
    }

    // Table detection (header + separator)
    if (
      !inTable &&
      trimmed.includes("|") &&
      i + 1 < lines.length &&
      /^\s*\|?[\s:-]+\|[\s|:-]*$/.test(lines[i + 1])
    ) {
      closeList();
      const splitRow = (r: string) =>
        r.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());
      const headers = splitRow(trimmed);
      out.push('<div class="my-3 overflow-x-auto rounded-lg border border-white/[0.08]"><table class="w-full text-xs text-left"><thead class="bg-white/[0.03] text-zinc-300 border-b border-white/[0.08]"><tr>');
      for (const h of headers) {
        out.push(`<th class="px-3 py-2 font-semibold">${renderInline(h)}</th>`);
      }
      out.push("</tr></thead><tbody class=\"divide-y divide-white/[0.05]\">");
      inTable = true;
      i++; // skip separator row
      continue;
    }
    if (inTable && trimmed.includes("|")) {
      const cells = trimmed.replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());
      out.push("<tr>");
      for (const c of cells) {
        out.push(`<td class="px-3 py-2 text-zinc-300">${renderInline(c)}</td>`);
      }
      out.push("</tr>");
      continue;
    } else if (inTable) {
      closeTable();
    }

    // Headings
    const hMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (hMatch) {
      closeList();
      const level = hMatch[1].length;
      const cls =
        level === 1
          ? "text-2xl font-bold text-white mt-6 mb-3 tracking-tight"
          : level === 2
            ? "text-xl font-semibold text-white mt-5 mb-2.5 tracking-tight border-b border-white/[0.06] pb-1.5"
            : level === 3
              ? "text-base font-semibold text-zinc-100 mt-4 mb-2"
              : "text-sm font-semibold text-zinc-200 mt-3 mb-1.5";
      out.push(`<h${level} class="${cls}">${renderInline(hMatch[2])}</h${level}>`);
      continue;
    }

    // Blockquote
    if (trimmed.startsWith("> ")) {
      closeList();
      out.push(
        `<blockquote class="my-3 border-l-2 border-[#FF5A1F]/70 pl-3.5 text-zinc-400 italic">${renderInline(trimmed.slice(2))}</blockquote>`
      );
      continue;
    }

    // Task checklist item
    const taskMatch = trimmed.match(/^[-*]\s+\[( |x|X)\]\s+(.+)$/);
    if (taskMatch) {
      if (inList !== "ul") {
        closeList();
        out.push('<ul class="my-2.5 space-y-1.5 list-none pl-1">');
        inList = "ul";
      }
      const checked = taskMatch[1].toLowerCase() === "x";
      out.push(
        `<li class="flex items-start gap-2 text-sm ${checked ? "text-zinc-500 line-through" : "text-zinc-300"}"><span class="mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded border ${checked ? "border-[#FF5A1F] bg-[#FF5A1F]/20 text-[#FF5A1F]" : "border-white/20"} text-[10px]">${checked ? "✓" : ""}</span><span>${renderInline(taskMatch[2])}</span></li>`
      );
      continue;
    }

    // Unordered list
    const ulMatch = trimmed.match(/^[-*+]\s+(.+)$/);
    if (ulMatch) {
      if (inList !== "ul") {
        closeList();
        out.push('<ul class="my-2.5 list-disc pl-5 space-y-1 text-sm text-zinc-300">');
        inList = "ul";
      }
      out.push(`<li>${renderInline(ulMatch[1])}</li>`);
      continue;
    }

    // Ordered list
    const olMatch = trimmed.match(/^\d+\.\s+(.+)$/);
    if (olMatch) {
      if (inList !== "ol") {
        closeList();
        out.push('<ol class="my-2.5 list-decimal pl-5 space-y-1 text-sm text-zinc-300">');
        inList = "ol";
      }
      out.push(`<li>${renderInline(olMatch[1])}</li>`);
      continue;
    }

    closeList();
    out.push(`<p class="my-2.5 text-sm text-zinc-300 leading-relaxed">${renderInline(trimmed)}</p>`);
  }

  if (inCode) {
    out.push(
      `<pre class="my-3 p-3 rounded-lg border border-white/[0.08] bg-[#09090b] overflow-x-auto font-mono text-xs text-zinc-200"><code>${escapeHtml(codeLines.join("\n"))}</code></pre>`
    );
  }
  closeList();
  closeTable();
  return out.join("\n");
}
