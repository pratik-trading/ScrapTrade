// One official name per material. Anything typed differently (case, dots, spaces) is mapped to it.
// Names not recognised are kept exactly as typed (only trimmed / extra spaces removed), never guessed.

const MATERIALS = ['M. S. Scrap', 'S. S. Scrap', 'Aluminium Scrap', 'Copper Scrap', 'Cast Iron', 'Plastic'];

// key = lower-case text with everything except letters/digits removed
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

// one material name
function normalizeMaterial(raw) {
  const text = String(raw ?? '').replace(/\s+/g, ' ').trim();
  if (!text) return text;
  return LOOKUP[keyOf(text)] || text;
}
const isKnownMaterial = raw => !!LOOKUP[keyOf(raw)];

// a materialType field, which may hold several names joined by commas ("MS Scrap, S.S. Scrap")
function normalizeMaterialField(raw) {
  const parts = String(raw ?? '').split(',').map(normalizeMaterial).filter(Boolean);
  return [...new Set(parts)].join(', ');
}
const unknownParts = raw => String(raw ?? '').split(',').map(s => s.trim()).filter(s => s && !isKnownMaterial(s));

// Mongoose plugin: cleans materialType (and every lineItems[].materialType) on every save.
function materialsPlugin(schema) {
  schema.pre('validate', function (next) {
    if (this.materialType) this.materialType = normalizeMaterialField(this.materialType);
    if (Array.isArray(this.lineItems)) {
      this.lineItems.forEach(li => { if (li.materialType) li.materialType = normalizeMaterial(li.materialType); });
    }
    next();
  });
}

module.exports = { MATERIALS, normalizeMaterial, normalizeMaterialField, isKnownMaterial, unknownParts, materialsPlugin };
