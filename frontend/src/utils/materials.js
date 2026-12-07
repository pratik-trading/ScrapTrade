// Same rules as backend/utils/materials.js. Used by the forms so a name is cleaned as soon as the user leaves the field.
export const MATERIALS = ['M. S. Scrap', 'S. S. Scrap', 'Aluminium Scrap', 'Copper Scrap', 'Cast Iron', 'Plastic'];

const ALIASES = {
  'M. S. Scrap': ['ms', 'msscrap', 'mildsteel', 'mildsteelscrap'],
  'S. S. Scrap': ['ss', 'ssscrap', 'stainlesssteel', 'stainlesssteelscrap', 'steel', 'steelscrap'],
  'Aluminium Scrap': ['aluminium', 'aluminiumscrap', 'aluminum', 'aluminumscrap'],
  'Copper Scrap': ['copper', 'copperscrap'],
  'Cast Iron': ['castiron', 'castironscrap'],
  Plastic: ['plastic', 'plasticscrap'],
};
const keyOf = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const LOOKUP = {};
Object.entries(ALIASES).forEach(([name, keys]) => keys.forEach(k => { LOOKUP[k] = name; }));
MATERIALS.forEach(m => { LOOKUP[keyOf(m)] = m; });

// "MS scrap" -> "M. S. Scrap". Unknown names are returned as typed (spaces tidied).
export const normalizeMaterial = raw => {
  const text = String(raw ?? '').replace(/\s+/g, ' ').trim();
  return text ? (LOOKUP[keyOf(text)] || text) : text;
};
