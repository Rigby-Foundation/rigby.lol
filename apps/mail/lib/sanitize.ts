// Client-side HTML email sanitizer + spy-pixel / remote-image blocker (Tuta-style)
export function sanitizeEmailHtml(
  rawHtml: string,
  allowRemoteImages: boolean
): { html: string; blockedImages: number } {
  if (typeof window === "undefined") {
    return { html: "", blockedImages: 0 };
  }
  const parser = new DOMParser();
  const doc = parser.parseFromString(rawHtml, "text/html");
  let blockedImages = 0;

  // Strip dangerous elements completely
  const forbidden = doc.querySelectorAll(
    "script, iframe, object, embed, form, input, button, textarea, select, link, meta, base, style"
  );
  forbidden.forEach((el) => el.remove());

  const walk = (el: Element) => {
    // Strip inline event handlers and dangerous URLs
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      const val = attr.value.trim();
      if (name.startsWith("on")) {
        el.removeAttribute(attr.name);
        continue;
      }
      if ((name === "href" || name === "src" || name === "action") && /^javascript:/i.test(val)) {
        el.removeAttribute(attr.name);
        continue;
      }
      if (name === "style" && !allowRemoteImages && /url\s*\(/i.test(val)) {
        el.setAttribute("style", val.replace(/url\s*\([^)]*\)/gi, "none"));
        blockedImages++;
      }
    }

    if (el.tagName === "A") {
      el.setAttribute("target", "_blank");
      el.setAttribute("rel", "noopener noreferrer");
    }

    if (el.tagName === "IMG") {
      const src = (el.getAttribute("src") || "").trim();
      if (!allowRemoteImages && /^https?:\/\//i.test(src)) {
        el.removeAttribute("src");
        el.setAttribute("data-blocked-src", src);
        el.setAttribute("alt", el.getAttribute("alt") || "[Remote image blocked]");
        el.setAttribute(
          "style",
          "display:inline-block;padding:2px 6px;border:1px dashed rgba(255,255,255,0.2);border-radius:4px;font-size:11px;color:#71717a;"
        );
        blockedImages++;
      } else {
        el.setAttribute("referrerpolicy", "no-referrer");
      }
    }

    for (const child of Array.from(el.children)) {
      walk(child);
    }
  };

  if (doc.body) {
    for (const child of Array.from(doc.body.children)) {
      walk(child);
    }
  }

  return { html: doc.body?.innerHTML || "", blockedImages };
}
