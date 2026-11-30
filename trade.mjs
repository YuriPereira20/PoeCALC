// Trade site searches for rare items: each mod is matched to its trade stat id, and a search of the base with those mods is built.
// The stat list is the trade API's: read once a day and kept in memory.

const STATS_URL = 'https://www.pathofexile.com/api/trade/data/stats';
const DAY = 24 * 60 * 60 * 1000;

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

// the list is kept for a day; when a refresh fails the older list is used; concurrent callers share one request
// shortcut: a failed refresh is retried by every request until it works, so a trade outage adds up to 10 s to each import; remember the failure for a few minutes if that shows up
let index = null, indexAt = 0, pending = null;
export async function tradeIndex() {
  if (index && Date.now() - indexAt < DAY) return index;
  pending ??= fetch(STATS_URL, { headers: { 'user-agent': 'poe-profit-calculator/1.0' }, signal: AbortSignal.timeout(10000) })
    .then(async (r) => {
      if (!r.ok) throw new Error(`trade respondeu HTTP ${r.status}`);
      index = indexStats((await r.json()).result);
      indexAt = Date.now();
      return index;
    })
    .catch((e) => { if (index) return index; throw e; })
    .finally(() => { pending = null; });
  return pending;
}
