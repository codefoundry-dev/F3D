import type { MaterialAttributeDto } from '@forethread/shared-types';

import { FEATURE_READERS, PRODUCT_READERS } from './material-attribute-product-readers';
import { NAME_ONLY, type Read, type ReadContext, READERS } from './material-attribute-readers';
import { readShorthand } from './material-attribute-shorthand';
import typeAttributes from './material-type-attributes.json';

/**
 * The attributes a material type has, and what an item's own text says about
 * each one.
 *
 * The list per category > type comes from the Smart Catalogue workbooks (see
 * `scripts/build-material-type-attributes.cjs`). Many of the attributes are taken
 * from ETIM 11.0 (ETIM International, ODC-By licence, which asks for credit). Values are read from the
 * item's name and description every time, not stored, so they always follow the
 * item. A reader gives a value only when the text states exactly one: a missing
 * value is better than a wrong one.
 */

interface TypeAttributes {
  must: string[];
  compare: string[];
  info: string[];
}

const CATALOGUE = typeAttributes as Record<string, Record<string, TypeAttributes>>;

export interface AttributeSource {
  categoryName: string;
  subCategory: string | null;
  name: string;
  description: string | null;
  /** Values a super admin checked. They are used instead of what the text states. */
  checked?: ReadonlyArray<{ name: string; value: string | null; checkedAt: Date }>;
}

/** The description as plain text: suppliers send it with HTML tags. */
function plainText(html: string | null): string {
  return (html ?? '')
    .replace(/<[^>]*>/g, ' ; ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');
}

/**
 * The attributes of the item's type, most important first, each with its checked
 * value, or else the value its text states, or null. Empty when the type has no
 * attribute list.
 */
export function readMaterialAttributes(item: AttributeSource): MaterialAttributeDto[] {
  const types = Object.hasOwn(CATALOGUE, item.categoryName) ? CATALOGUE[item.categoryName] : {};
  const type = Object.hasOwn(types, item.subCategory ?? '') ? types[item.subCategory ?? ''] : null;
  if (!type) return [];

  const attributes = new Set([...type.must, ...type.compare, ...type.info]);
  const description = plainText(item.description);
  const checked = new Map(item.checked?.map((value) => [value.name, value]));
  const read = (name: string, level: MaterialAttributeDto['level']): MaterialAttributeDto => {
    const sure = checked.get(name);
    if (sure) return { name, level, value: sure.value, checkedAt: sure.checkedAt.toISOString() };

    const reader = Object.hasOwn(READERS, name) ? READERS[name] : undefined;
    const context = { category: item.categoryName, type: item.subCategory ?? '', attributes };
    const inName: ReadContext = { ...context, from: 'name' };
    let value: Read = readShorthand(name, item.name, inName);
    if (value === undefined && level === 'MUST' && Object.hasOwn(PRODUCT_READERS, name)) {
      value = PRODUCT_READERS[name](item.name, inName);
    }
    if (value === undefined && Object.hasOwn(FEATURE_READERS, name)) {
      value = FEATURE_READERS[name](item.name, inName);
    }
    if (value === undefined) value = reader?.(item.name, inName);
    // A name that states two values is not settled by its description.
    if (value === undefined && !NAME_ONLY.has(name)) {
      value = reader?.(description, { ...context, from: 'description' });
    }
    return { name, level, value: value ?? null, checkedAt: null };
  };
  return [
    ...type.must.map((name) => read(name, 'MUST')),
    ...type.compare.map((name) => read(name, 'COMPARE')),
    ...type.info.map((name) => read(name, 'INFO')),
  ];
}
