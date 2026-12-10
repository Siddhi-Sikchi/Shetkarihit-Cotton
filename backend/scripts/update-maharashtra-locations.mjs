import { writeFileSync } from 'node:fs';

// Maharashtra Department of Land Records LGD web services:
// https://mahavillages.mahabhumi.gov.in/pdf/LGD%20WebServices.pdf
const base = 'http://115.124.105.220/API/';
async function get(name) {
  const response = await fetch(base + name, { method: 'POST', signal: AbortSignal.timeout(60_000) });
  if (!response.ok) throw new Error(`${name}: HTTP ${response.status}`);
  const rows = await response.json();
  if (!Array.isArray(rows)) throw new Error(`${name}: expected an array`);
  return rows;
}
const [districts, talukas, villages] = await Promise.all([
  get('GetAllDistricts'), get('GetAllTalukas'), get('GetAllVillages'),
]);
if (districts.length !== 36 || talukas.length < 350 || villages.length < 44000) throw new Error('Official directory returned too few locations');
const districtCodes = new Set(districts.map(row => row.districtcode));
const talukaCodes = new Set(talukas.map(row => row.subdistrictcode));
if (talukas.some(row => !districtCodes.has(row.districtcode)) || villages.some(row => !districtCodes.has(row.districtcode) || !talukaCodes.has(row.subdistrictcode))) throw new Error('Directory hierarchy is incomplete');
if (new Set(villages.map(row => row.villagecode)).size !== villages.length) throw new Error('Village LGD codes are not unique');

const cell = value => `"${String(value ?? '').replaceAll('"', '""')}"`;
const line = values => values.map(cell).join(',');
const heading = 'level,lgd_code,name,name_local,parent_code,state_code';
const districtLines = districts.map(row => line(['DISTRICT', row.districtcode, row.districtnameenglish, row.districtlocalname, 27, 27]));
const talukaLines = talukas.map(row => line(['SUBDISTRICT', row.subdistrictcode, row.subdistrictnameenglish, row.subdistrictlocalname, row.districtcode, 27]));
const villageLines = villages.map(row => line(['VILLAGE', row.villagecode, row.villagenameenglish, row.villagelocalname, row.subdistrictcode, 27]));
writeFileSync(new URL('../../data/maharashtra_locations.csv', import.meta.url), [heading, line(['STATE', 27, 'Maharashtra', 'महाराष्ट्र', '', 27]), ...districtLines, ...talukaLines, ...villageLines].join('\n') + '\n');
writeFileSync(new URL('../../data/maharashtra_villages.csv', import.meta.url), [heading, ...villageLines].join('\n') + '\n');
console.log(`Updated Maharashtra locations: ${districts.length} districts, ${talukas.length} talukas, ${villages.length} villages`);
