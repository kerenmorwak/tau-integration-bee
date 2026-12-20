// Only explicit math delimiters and **bold** are formatted. Imported text is never HTML.
// KaTeX is optional: a failed download leaves readable source and never blocks answering.
const token = /\\\[([\s\S]*?)\\\]|\\\(([\s\S]*?)\\\)|\*\*([^*]+)\*\*/g;
const cache = new WeakMap();
export function renderRichText(element, value) {
  const source = String(value ?? "");
  const engine = globalThis.katex;
  const renderedWithMath = !!engine;
  const previous = cache.get(element);
  if (previous?.source === source && previous.engine === renderedWithMath && previous.first === element.firstChild && previous.last === element.lastChild) return;
  element.dataset.richSource = source;
  element.dataset.richEngine = String(renderedWithMath);
  element.classList.add("rich-text");
  element.replaceChildren();
  let end = 0;
  for (const match of source.matchAll(token)) {
    element.append(document.createTextNode(source.slice(end, match.index)));
    if (match[3] !== undefined) {
      const strong = document.createElement("strong");
      strong.textContent = match[3]; element.append(strong);
    } else {
      const display = match[1] !== undefined, tex = match[1] ?? match[2];
      const span = document.createElement("span");
      span.className = display ? "rich-math display-math" : "rich-math";
      span.dir = "ltr";
      span.textContent = tex;
      if (engine) {
        try { engine.render(tex, span, { displayMode: display, throwOnError: false, trust: false, strict: "ignore", maxExpand: 200, maxSize: 12 }); }
        catch { span.textContent = tex; }
      }
      element.append(span);
    }
    end = match.index + match[0].length;
  }
  element.append(document.createTextNode(source.slice(end)));
  cache.set(element, { source, engine: renderedWithMath, first: element.firstChild, last: element.lastChild });
}

export const hasMatrix = value => /\\begin\{(?:[pbvBV]?matrix|array)\}/.test(String(value));

// A late math download upgrades the existing text, without rebuilding answer buttons.
globalThis.addEventListener?.("bee-math-ready", () => {
  document.querySelectorAll("[data-rich-source]").forEach(el => renderRichText(el, el.dataset.richSource));
});
