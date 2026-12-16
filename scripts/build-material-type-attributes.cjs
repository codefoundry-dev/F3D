/**
 * Rebuilds the attribute list each material type has, from the Smart Catalogue
 * workbooks (`docs/smart-catalogue/*-attributes.xlsx`).
 *
 *   node scripts/build-material-type-attributes.cjs
 *
 * It reads the "Final use" column, so a choice typed in "Your decision" is
 * picked up once the workbook has been saved in Excel.
 */
const { readdirSync, writeFileSync } = require('node:fs');
const { createRequire } = require('node:module');
const { join, resolve } = require('node:path');

const ROOT = resolve(__dirname, '..');
const SOURCE = join(ROOT, 'docs/smart-catalogue');
const TARGET = join(ROOT, 'apps/backend/src/modules/materials/material-type-attributes.json');
const ExcelJS = createRequire(join(ROOT, 'apps/backend/package.json'))('exceljs');

const LEVELS = { Must: 'must', Compare: 'compare', Info: 'info' };

/** A cell's value; for a formula, the value Excel last calculated. */
function value(cell) {
  const raw = cell.value;
  return raw && typeof raw === 'object' && 'result' in raw ? raw.result : raw;
}

async function main() {
  const catalogue = {};
  const files = readdirSync(SOURCE).filter((f) => /^[a-z].*-attributes\.xlsx$/.test(f));
  for (const file of files.sort()) {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.readFile(join(SOURCE, file));
    const title = String(value(workbook.getWorksheet('Read me').getCell('A1')));
    const category = title.replace(/ attributes for the Smart Catalogue$/, '');
    if (category === title) throw new Error(`${file}: unexpected title "${title}"`);

    const sheet = workbook.getWorksheet('Attributes by type');
    const columns = {};
    sheet.getRow(1).eachCell((cell, i) => (columns[value(cell)] = i));
    const types = {};
    sheet.eachRow((row, i) => {
      const at = (name) => value(row.getCell(columns[name]));
      const name = at('Attribute');
      if (i === 1 || !name) return;
      const use = at('Final use');
      // "Leave out" and the like: the attribute is not used for this type.
      if (!LEVELS[use]) return;
      const type = (types[at('Type (sub-category)')] ??= { must: [], compare: [], info: [] });
      type[LEVELS[use]].push(name);
    });
    catalogue[category] = types;
  }
  // One type per line keeps the file readable and its diffs small.
  const body = Object.entries(catalogue)
    .map(
      ([category, types]) =>
        `  ${JSON.stringify(category)}: {\n${Object.entries(types)
          .map(([type, levels]) => `    ${JSON.stringify(type)}: ${JSON.stringify(levels)}`)
          .join(',\n')}\n  }`,
    )
    .join(',\n');
  writeFileSync(TARGET, `{\n${body}\n}\n`);
  const all = Object.values(catalogue).flatMap((t) => Object.values(t));
  console.log(
    `${Object.keys(catalogue).length} categories, ${all.length} types, ${all.reduce(
      (n, t) => n + t.must.length + t.compare.length + t.info.length,
      0,
    )} attributes`,
  );
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
