// Trade site searches for rare items: each mod is matched to its trade stat id, and a search of the base with those mods is built.
// The stat list is the trade API's, kept in data/trade-stats.json.
import { readFile, writeFile } from 'node:fs/promises';

const STATS_URL = 'https://www.pathofexile.com/api/trade/data/stats';
const STATS_FILE = new URL('data/trade-stats.json', import.meta.url);

// one key per stat text: "+92 to maximum Life" and "+# to maximum Life" both become "# to maximum life"
export const norm = (s) => s.toLowerCase().replace(/[+-]?(\d+(\.\d+)?|#)/g, '#').replace(/\s+/g, ' ').trim();

// explicit and fractured stats by key, the "(Local)" ones apart; holes: one flag per number of the text, true for a # placeholder
export function indexStats(result) {
  const idx = { explicit: new Map(), explicitLocal: new Map(), fractured: new Map(), fracturedLocal: new Map() };
  for (const g of result) {
    if (g.id !== 'explicit' && g.id !== 'fractured') continue;
    for (const e of g.entries) {
      if (e.option || e.text.includes('\n')) continue;
      const local = e.text.endsWith(' (Local)');
      const text = local ? e.text.slice(0, -' (Local)'.length) : e.text;
      const map = idx[g.id + (local ? 'Local' : '')], key = norm(text);
      if (!map.has(key)) map.set(key, { id: e.id, holes: (text.match(/[+-]?(\d+(\.\d+)?|#)/g) ?? []).map((t) => t.includes('#')) });
    }
  }
  return idx;
}

// the search of a base with its mods: one filter per mod that has a stat id, with 80% of its value as the minimum
export function tradeQuery(idx, { base, slot, mods }) {
  // shortcut: "local" is guessed from the slot, so a mod that exists both ways can pick the wrong filter on an odd base; upgrade to a base type table if searches come back empty
  const local = /^(Weapon|Helmet|Body Armour|Gloves|Boots)/.test(slot) && !/Quiver/.test(base);
  const filters = [];
  for (const m of mods) {
    if (m.crafted) continue; // the buyer can craft it, so it is not searched (it still counts in total)
    const g = m.fractured ? 'fractured' : 'explicit', key = norm(m.text);
    const e = (local && idx[g + 'Local'].get(key)) || idx[g].get(key);
    if (!e || filters.some((f) => f.id === e.id)) continue;
    // the numbers at the # places of the trade text; a literal number in the text is not a value
    const vals = (m.text.match(/[+-]?\d+(\.\d+)?/g) ?? []).filter((_, i) => e.holes[i]).map(Number);
    const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
    filters.push(avg > 0 ? { id: e.id, value: { min: Math.floor(avg * 0.8) } } : { id: e.id });
  }
  if (!filters.length) return null;
  return {
    q: { query: { type: base, stats: [{ type: 'and', filters }], filters: { type_filters: { filters: { rarity: { option: 'nonunique' } } } } }, sort: { price: 'asc' } },
    used: filters.length,
    total: mods.length,
  };
}

// pathofexile.com answers 403 to the hosting server, so the list is a file: sync.mjs downloads it on a PC and it is
// deployed with the code. It only changes when a patch adds mods.
let index = null;
export const tradeIndex = async () => (index ??= indexStats(JSON.parse(await readFile(STATS_FILE, 'utf8'))));

// downloads the list and keeps only what indexStats reads (2 MB down to about a third)
export async function syncTradeStats() {
  const r = await fetch(STATS_URL, { headers: { 'user-agent': 'poe-profit-calculator/1.0' }, signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error(`trade respondeu HTTP ${r.status}`);
  const groups = (await r.json()).result.filter((g) => g.id === 'explicit' || g.id === 'fractured')
    .map((g) => ({ id: g.id, entries: g.entries.filter((e) => !e.option && !e.text.includes('\n')).map(({ id, text }) => ({ id, text })) }));
  if (!groups.some((g) => g.entries.length)) throw new Error('lista de mods do trade vazia');
  await writeFile(STATS_FILE, JSON.stringify(groups));
  return groups.reduce((n, g) => n + g.entries.length, 0);
}
