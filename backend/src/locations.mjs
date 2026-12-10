import { readFileSync } from 'node:fs';

const csv = readFileSync(new URL('../../data/maharashtra_locations.csv', import.meta.url), 'utf8');

function* rows(source) {
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < source.length; i += 1) {
    const char = source[i];
    if (char === '"') {
      if (quoted && source[i + 1] === '"') { field += '"'; i += 1; }
      else quoted = !quoted;
    } else if (char === ',' && !quoted) {
      row.push(field);
      field = '';
    } else if ((char === '\n' || char === '\r') && !quoted) {
      if (char === '\r' && source[i + 1] === '\n') i += 1;
      row.push(field);
      if (row.some(Boolean)) yield row;
      row = [];
      field = '';
    } else field += char;
  }
  row.push(field);
  if (row.some(Boolean)) yield row;
}

const byLevel = new Map();
const byParent = new Map();
let first = true;
for (const [level, code, name, localName, parent, state] of rows(csv)) {
  if (first) { first = false; continue; }
  if (Number(state) !== 27 || !['DISTRICT', 'SUBDISTRICT', 'VILLAGE'].includes(level)) continue;
  const location = { lgd_code: Number(code), name, name_local: localName || null };
  const levelEntries = byLevel.get(level) || [];
  levelEntries.push(location);
  byLevel.set(level, levelEntries);
  const key = `${level}:${parent}`;
  const childEntries = byParent.get(key) || [];
  childEntries.push(location);
  byParent.set(key, childEntries);
}
const compare = (a, b) => a.name.localeCompare(b.name, 'en');
for (const entries of byLevel.values()) entries.sort(compare);
for (const entries of byParent.values()) entries.sort(compare);

export function listMaharashtraLocations(level, parent) {
  if (level === 'DISTRICT') return byLevel.get(level) || [];
  return byParent.get(`${level}:${parent}`) || [];
}
