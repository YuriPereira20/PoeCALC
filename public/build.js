// Reads a Path of Building export code: base64url of a zlib stream that holds the build XML. Only readBuild takes
// a DOM Document; everything else also runs in Node (test.mjs).

const invalid = () => new Error('Código inválido: copie de novo no Path of Building');
// PoB writes colour codes (^4, ^xE05030) inside labels and names
export const stripColors = (s) => s?.replace(/\^(x[0-9A-Fa-f]{6}|\d)/g, '').trim();
// direct children with this tag name
const kids = (el, tag) => [...(el?.children ?? [])].filter((c) => c.tagName === tag);

export async function decodeCode(code) {
  const s = String(code ?? '').replace(/\s+/g, '');
  if (!s) throw new Error('Código vazio');
  if (s.length > 400000) throw new Error('Código grande demais');
  let bytes;
  try {
    bytes = Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  } catch {
    throw invalid();
  }
  // read chunk by chunk: a compressed bomb stops at the limit instead of filling the memory
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate')).getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    let r;
    try { r = await reader.read(); } catch { throw invalid(); }
    if (r.done) break;
    if ((size += r.value.length) > 5000000) throw new Error('Código grande demais');
    chunks.push(r.value);
  }
  const all = new Uint8Array(size);
  let off = 0;
  for (const c of chunks) { all.set(c, off); off += c.length; }
  return new TextDecoder().decode(all);
}

// header lines look like "Word: value"; mod lines do not (only used when the item has no Implicits line)
const isHeader = (l) => /^[A-Za-z][^{}:]*: /.test(l);

// one mod line: its leading {tags}, the variant filter, and every (a-b) range resolved; null when the variant is not the selected one
const modOf = (line, variant) => {
  const [, tagged, text] = /^((?:\{[^}]*\})*)(.*)$/.exec(line);
  const tags = Object.fromEntries((tagged.match(/\{[^}]*\}/g) ?? []).map((t) => {
    const [k, ...v] = t.slice(1, -1).split(':');
    return [k, v.join(':')];
  }));
  if (tags.variant !== undefined && !tags.variant.split(',').map(Number).includes(variant)) return null;
  const r = tags.range !== undefined ? Number(tags.range) : 0.5;
  const resolved = text.replace(/\((-?\d+(?:\.\d+)?)-(-?\d+(?:\.\d+)?)\)/g, (_, a, b) => {
    const v = Number(a) + (Number(b) - Number(a)) * r;
    // whole numbers round half up; otherwise keep the decimals of a or b, whichever has more
    if (!a.includes('.') && !b.includes('.')) return String(Math.floor(v + 0.5));
    return v.toFixed(Math.max((a.split('.')[1] ?? '').length, (b.split('.')[1] ?? '').length));
  });
  return { text: resolved, crafted: 'crafted' in tags, fractured: 'fractured' in tags };
};

// Item text: rarity and name lines, header lines up to "Implicits: N", then the mods. Blank lines (the whitespace
// around <ModRange> children) are dropped, so they never become mods.
export function parseItem(text) {
  const all = String(text).split('\n').map((l) => l.trim()).filter(Boolean);
  const rarity = /^Rarity: (\w+)$/.exec(all[0] ?? '')?.[1].toLowerCase();
  const hasBase = rarity !== 'normal' && rarity !== 'magic';
  const name = all[1] ?? null;
  const base = hasBase ? all[2] ?? null : null;
  const rest = all.slice(hasBase ? 3 : 2);
  const corrupted = rest.includes('Corrupted');
  // state lines that PoB writes among the mods
  const lines = rest.filter((l) => !/^(Corrupted|Fractured Item|Synthesised Item)$/.test(l));
  const at = lines.findIndex((l) => /^Implicits: \d+$/.test(l));
  const head = at < 0 ? lines.filter(isHeader) : lines.slice(0, at);
  const body = at < 0 ? lines.filter((l) => !isHeader(l)) : lines.slice(at + 1);
  const n = at < 0 ? 0 : Number(lines[at].split(': ')[1]);
  const sockets = head.find((l) => l.startsWith('Sockets: '));
  const sizes = (sockets?.split(': ')[1] ?? '').split(' ').filter(Boolean).map((g) => g.split('-').length);
  const links = sizes.length ? Math.max(...sizes) : 0;
  const sel = head.map((l) => /^Selected Variant: (\d+)/.exec(l)).find(Boolean);
  const variant = sel ? Number(sel[1]) : 1;
  const mods = (ls) => ls.map((l) => modOf(l, variant)).filter(Boolean);
  return { rarity, name, base, links, corrupted, implicits: mods(body.slice(0, n)), mods: mods(body.slice(n)) };
}

// the gear in PoB's order; other slots (swap weapons, tree jewels) come after it, in document order
const ITEM_ORDER = ['Weapon 1', 'Weapon 2', 'Helmet', 'Body Armour', 'Gloves', 'Boots', 'Amulet', 'Ring 1', 'Ring 2', 'Belt', 'Flask 1', 'Flask 2', 'Flask 3', 'Flask 4', 'Flask 5'];
const itemsOf = (doc) => {
  const el = doc.querySelector('Items');
  // the item's own text nodes only: child elements (ModRange) are not part of the item text
  const texts = new Map(kids(el, 'Item').map((it) => [it.getAttribute('id'), [...it.childNodes].filter((n) => n.nodeType === 3).map((n) => n.nodeValue).join('')]));
  const sets = kids(el, 'ItemSet');
  const set = sets.find((s) => s.getAttribute('id') === el?.getAttribute('activeItemSet')) ?? sets[0];
  // old files keep their Slot elements directly under Items
  const found = [];
  for (const s of kids(set ?? el, 'Slot')) {
    const id = s.getAttribute('itemId');
    if (s.getAttribute('active') !== 'false' && id !== '0' && texts.has(id)) found.push([s.getAttribute('name'), texts.get(id)]);
  }
  // jewels socketed in the active tree spec (1-based)
  const tree = doc.querySelector('Tree');
  const spec = kids(tree, 'Spec')[(Number(tree?.getAttribute('activeSpec')) || 1) - 1];
  for (const sk of kids(spec, 'Sockets').flatMap((x) => kids(x, 'Socket'))) {
    const id = sk.getAttribute('itemId');
    if (id !== '0' && texts.has(id)) found.push(['Jewel', texts.get(id)]);
  }
  const rank = (slot) => (ITEM_ORDER.includes(slot) ? ITEM_ORDER.indexOf(slot) : ITEM_ORDER.length);
  return found.sort((a, b) => rank(a[0]) - rank(b[0])).map(([slot, text]) => {
    const it = parseItem(text);
    return { slot, ...it, name: stripColors(it.name) };
  });
};

// the gem groups of the active skill set: each Skill that is enabled and has an enabled gem; mainIdx counts all Skills
const groupsOf = (doc, mainIdx) => {
  const sk = doc.querySelector('Skills');
  const sets = kids(sk, 'SkillSet');
  const set = sets.find((s) => s.getAttribute('id') === sk?.getAttribute('activeSkillSet')) ?? sets[0] ?? sk;
  const out = [];
  kids(set, 'Skill').forEach((el, i) => {
    const gems = kids(el, 'Gem')
      .filter((g) => g.getAttribute('enabled') !== 'false' && g.getAttribute('nameSpec'))
      .map((g) => ({
        name: g.getAttribute('nameSpec'),
        level: Number(g.getAttribute('level')),
        quality: Number(g.getAttribute('quality')),
        support: (g.getAttribute('skillId') ?? '').startsWith('Support'),
      }));
    if (el.getAttribute('enabled') !== 'false' && gems.length) {
      out.push({ slot: el.getAttribute('slot'), label: stripColors(el.getAttribute('label') ?? ''), main: i + 1 === mainIdx, gems });
    }
  });
  return out;
};

// class, level, stats (first value wins), the active items and the gem groups of a parsed build XML
export function readBuild(doc) {
  const B = doc.querySelector('Build');
  const stats = {};
  for (const s of B.querySelectorAll('PlayerStat')) {
    const k = s.getAttribute('stat');
    if (!Object.hasOwn(stats, k)) stats[k] = Number(s.getAttribute('value'));
  }
  const asc = B.getAttribute('ascendClassName');
  return {
    className: B.getAttribute('className'),
    ascendancy: asc && asc !== 'None' ? asc : null,
    level: Number(B.getAttribute('level')),
    stats,
    items: itemsOf(doc),
    groups: groupsOf(doc, Number(B.getAttribute('mainSocketGroup'))),
  };
}
