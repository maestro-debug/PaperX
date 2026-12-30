/* Tiny XML parser for Office files (no DTDs). Node: {name, attrs, kids:[Node|string]} */
const ENT = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };
export const unesc = s => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) =>
  e[0] === "#" ? String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : (ENT[e] ?? m));

export function parseXml(src) {
  const root = { name: "#root", attrs: {}, kids: [] }, stack = [root];
  let i = 0; const n = src.length;
  while (i < n) {
    const lt = src.indexOf("<", i);
    if (lt < 0) { pushText(src.slice(i)); break; }
    if (lt > i) pushText(src.slice(i, lt));
    if (src.startsWith("<!--", lt)) { i = src.indexOf("-->", lt) + 3; continue; }
    if (src.startsWith("<![CDATA[", lt)) { const e = src.indexOf("]]>", lt); top().kids.push(src.slice(lt + 9, e)); i = e + 3; continue; }
    if (src[lt + 1] === "?" || src[lt + 1] === "!") { i = src.indexOf(">", lt) + 1; continue; }
    const gt = findTagEnd(src, lt);
    const raw = src.slice(lt + 1, gt);
    if (raw[0] === "/") { if (stack.length > 1) stack.pop(); i = gt + 1; continue; }
    const self = raw.endsWith("/");
    const body = self ? raw.slice(0, -1) : raw;
    const m = body.match(/^([^\s/>]+)/); const name = m ? m[1] : "";
    const attrs = {}; const re = /([^\s=]+)\s*=\s*("([^"]*)"|'([^']*)')/g; let a;
    while ((a = re.exec(body.slice(name.length)))) attrs[a[1]] = unesc(a[3] ?? a[4]);
    const node = { name, attrs, kids: [] };
    top().kids.push(node);
    if (!self) stack.push(node);
    i = gt + 1;
  }
  return root;
  function top() { return stack[stack.length - 1]; }
  function pushText(t) { if (t) top().kids.push(unesc(t)); }
}
function findTagEnd(s, from) {
  let q = null;
  for (let i = from + 1; i < s.length; i++) { const c = s[i]; if (q) { if (c === q) q = null; } else if (c === '"' || c === "'") q = c; else if (c === ">") return i; }
  return s.length - 1;
}
const local = n => n.includes(":") ? n.split(":")[1] : n;
export const els = node => (node?.kids || []).filter(k => typeof k !== "string");
export const kid = (node, name) => els(node).find(k => k.name === name || local(k.name) === name);
export const kids = (node, name) => els(node).filter(k => k.name === name || local(k.name) === name);
export function all(node, name, out = []) { for (const k of els(node)) { if (k.name === name || local(k.name) === name) out.push(k); all(k, name, out); } return out; }
export function text(node) { if (!node) return ""; return node.kids.map(k => typeof k === "string" ? k : text(k)).join(""); }
export const attr = (node, name) => node ? (node.attrs[name] ?? Object.entries(node.attrs).find(([k]) => local(k) === name)?.[1]) : undefined;
