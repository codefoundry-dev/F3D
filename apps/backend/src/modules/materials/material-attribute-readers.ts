/**
 * How each attribute is read from an item's text, by attribute name. These
 * readers hold for every type; `material-attribute-shorthand.ts` adds the short
 * forms that mean something only on certain types.
 */

export interface ReadContext {
  category: string;
  /** The item's type. */
  type: string;
  /** Which of the item's texts is being read. */
  from: 'name' | 'description';
  /** Every attribute of the item's type. */
  attributes: ReadonlySet<string>;
}

/** The value, null when the text states several, undefined when it states none. */
export type Read = string | null | undefined;
export type Reader = (text: string, context: ReadContext) => Read;

// ── Helpers ───────────────────────────────────────────────────────────────────

/** The only value in the set; null when there are several, undefined when none. */
function only(found: ReadonlySet<string>): Read {
  return found.size > 1 ? null : [...found][0];
}

/** The value when every match in the text gives the same one. */
export function one(
  pattern: RegExp,
  format: (match: RegExpMatchArray) => string | undefined,
): Reader {
  return (text) => {
    const found = new Set<string>();
    for (const match of text.matchAll(pattern)) {
      const value = format(match);
      if (value) found.add(value);
    }
    return only(found);
  };
}

/** The label of the only entry whose pattern is in the text. */
export const pick =
  (options: [RegExp, string][]) =>
  (text: string): Read =>
    only(new Set(options.filter(([pattern]) => pattern.test(text)).map(([, label]) => label)));

/** The first reader that has something to say. */
export function first(...readers: Reader[]): Reader {
  return (text, context) => {
    for (const read of readers) {
      const value = read(text, context);
      if (value !== undefined) return value;
    }
    return undefined;
  };
}

/**
 * A figure that stands on its own: not the end of a range ("10-60W", "from 30
 * mA"), a fraction, a size ("2x5W"), a limit ("<0.25W") or a longer number
 * ("4,500", "0,8").
 */
export const NUM = String.raw`(?<![\d./x×<-]|\d,|(?:from|to)\s)(\d+(?:\.\d+)?)`;
/** What may not follow a figure's unit: more of the word, or another setting. */
export const END = String.raw`(?![a-z0-9²³]|\s?/\s?\d|\sto\s)`;

/** One figure with a unit. `pattern` is the unit as it is written in names. */
export const figure = (pattern: string, unit: string): Reader =>
  one(new RegExp(`${NUM}\\s?${pattern}${END}`, 'gi'), (m) => `${Number(m[1])} ${unit}`);

/** Several settings of one fitting: "3000/4000/6000K", "10/20W". */
const settings = (digits: string, pattern: string, unit: string): Reader =>
  one(
    new RegExp(
      `(?<![\\d./])(${digits}(?:\\s?${pattern})?(?:\\s?/\\s?${digits}(?:\\s?${pattern})?){1,4})(?<=${pattern})(?![a-z0-9])`,
      'gi',
    ),
    (m) => `${[...m[1].matchAll(/\d+(?:\.\d+)?/g)].join(' / ')} ${unit}`,
  );

// ── Colour and material ───────────────────────────────────────────────────────

const COLOURS: [RegExp, string][] = [
  ...['white', 'black', 'red', 'blue', 'green', 'yellow', 'orange', 'brown', 'pink'].map(
    (colour): [RegExp, string] => [
      new RegExp(`\\b${colour}\\b`, 'i'),
      colour[0].toUpperCase() + colour.slice(1),
    ],
  ),
  [/\bgr[ea]y\b/i, 'Grey'],
  [/\b(purple|violet)\b/i, 'Purple'],
  [/\b(clear|transparent)\b/i, 'Clear'],
  [/\bsilver\b/i, 'Silver'],
  [/\bbeige\b/i, 'Beige'],
  [/\bcream\b/i, 'Cream'],
];
const GREEN_YELLOW = /\b(green\W{0,3}yellow|yellow\W{0,3}green|gn\/ye|g\/y)\b/i;

const colour: Reader = (text) => {
  if (!GREEN_YELLOW.test(text)) return pick(COLOURS)(text);
  return pick(COLOURS)(text.replace(GREEN_YELLOW, ' ')) === undefined ? 'Green/yellow' : null;
};

const material = pick([
  [/\b(stainless( steel)?|s\/steel)\b/i, 'Stainless steel'],
  [/(?<!stainless |s\/)\bsteel\b/i, 'Steel'],
  [/\balumini?um\b/i, 'Aluminium'],
  [/\bbrass\b/i, 'Brass'],
  [/\bcopper\b/i, 'Copper'],
  [/\b(u?pvc)\b/i, 'PVC'],
  [/\bnylon\b/i, 'Nylon'],
  [/\bpolycarbonate\b/i, 'Polycarbonate'],
  [/\bhdpe\b/i, 'HDPE'],
]);

const CABLE_MATERIAL: Record<string, string> = {
  XLPE: 'XLPE',
  'X-90': 'XLPE',
  PVC: 'PVC',
  LSZH: 'LSZH compound',
  PE: 'PE',
  EPR: 'EPR rubber',
  PUR: 'PUR',
};
const CABLE_PLASTIC = '(XLPE|X-90|PVC|LSZH|PE|EPR|PUR)';
/** "XLPE/PVC" names the insulation, then the sheath. */
const cableLayers = (layer: 1 | 2): Reader =>
  one(
    new RegExp(`\\b${CABLE_PLASTIC}\\s?/\\s?${CABLE_PLASTIC}\\b`, 'gi'),
    (m) => CABLE_MATERIAL[m[layer].toUpperCase()],
  );
/** "Insulation: PVC", "PVC V90 insulated". */
const cableLayer = (label: string, adjective: string): Reader =>
  one(
    new RegExp(
      `\\b${label}:\\s*${CABLE_PLASTIC}\\b|\\b${CABLE_PLASTIC}(?:\\sV-?\\d+[A-Z]*)?\\s${adjective}\\b`,
      'gi',
    ),
    (m) => CABLE_MATERIAL[(m[1] ?? m[2]).toUpperCase()],
  );

// ── Electrical ────────────────────────────────────────────────────────────────

const VOLTS =
  /(?<![\d./x×-]|\d,)(\d+(?:\.\d+)?(?:\s?[-/]\s?\d+)?)\s?(k?)V(?:olts?)?\s?(AC\/DC|AC|DC|a\.c\.|d\.c\.)?(?![a-z0-9]|\s?\/\s?\d)/gi;
const volts = one(VOLTS, (m) => `${m[1].replace(/\s/g, '')} ${m[2] ? 'kV' : 'V'}`);
const voltageType = one(VOLTS, (m) => m[3]?.toUpperCase().replace(/\./g, ''));

const CONTROL_VOLTAGE = ['Coil or control voltage', 'Supply voltage'];
/** A contactor's "240V coil" is its coil voltage, not the voltage it switches. */
const ratedVoltage: Reader = (text, context) =>
  /\bcoil\b/i.test(text) || CONTROL_VOLTAGE.some((name) => context.attributes.has(name))
    ? undefined
    : volts(text, context);
const coilOnly =
  (read: Reader): Reader =>
  (text, context) =>
    /\bcoil\b/i.test(text) ? read(text, context) : undefined;

const amps = one(
  new RegExp(`(?<!cat\\s?)${NUM}(?:\\s?amps?|A)${END}`, 'gi'),
  (m) => `${Number(m[1])} A`,
);
/** "110W x 52H x 33D" is a width. */
const SIDES = /\d\s?(?:mm)?\s?[HWD]\s?[x×]\s?\d+(?:\.\d+)?\s?(?:mm)?\s?[HWD]\b/i;
const watts: Reader = (text, context) =>
  SIDES.test(text)
    ? undefined
    : first(settings(String.raw`\d+(?:\.\d+)?`, 'W', 'W'), figure('W(?:atts?)?', 'W'))(
        text,
        context,
      );
const kilowatts = figure('kW', 'kW');

/**
 * A contactor's poles are contacts too ("4P (2NO 2NC)", "3 poles (3NO)"); this
 * reads the auxiliary ones.
 */
const contacts =
  (kind: 'NO' | 'NC' | 'CO'): Reader =>
  (text, context) =>
    context.attributes.has('Main contacts, normally open') && /\b4\s?P\b/i.test(text)
      ? undefined
      : one(
          new RegExp(`(?<![\\d.]|p\\s?\\(|poles?\\s\\()(\\d)\\s?(?:x\\s?)?${kind}(?![a-z])`, 'gi'),
          (m) => m[1],
        )(text, context);

const poles = one(
  /(?<![\d./])([1-5])\s?(?:P|poles?)(?:\s?\+\s?(N))?(?![a-z0-9])/gi,
  (m) => `${m[1]}${m[2] ? ' + N' : ''}`,
);

// ── Cable ─────────────────────────────────────────────────────────────────────

/** Cable names write a conductor of 2.5 mm² as "2.5mm" or "4G1,5" too. */
const conductorSize: Reader = (text, context) =>
  context.category === 'Cable'
    ? one(
        /(?<![\d./])(?:(?<=\dG)|(?<![a-z]))(\d{1,3}(?:[.,]\d{1,2})?)\s?mm(?:2|²|\s?sq)?(?![a-z0-9])|\b\d{1,2}G(\d{1,3}(?:[.,]\d{1,2})?)\b/gi,
        (m) => `${Number((m[1] ?? m[2]).replace(',', '.'))} mm²`,
      )(text, context)
    : one(
        new RegExp(`${NUM}\\s?(?:mm2|mm²|mm\\s?sq|sq\\s?mm)(?![a-z0-9])`, 'gi'),
        (m) => `${Number(m[1])} mm²`,
      )(text, context);

const cores = first(
  one(/(?<![\d./])(\d{1,2})\s?(?:C|cores?)(?![a-z0-9])/gi, (m) => String(Number(m[1]))),
  // "4G" is four conductors with the earth.
  one(/\b(\d{1,2})G\d/g, (m) => String(Number(m[1]) - 1)),
);
const yesIf =
  (pattern: RegExp): Reader =>
  (text) =>
    pattern.test(text) ? 'Yes' : undefined;

// ── Sizes ─────────────────────────────────────────────────────────────────────

const metres = figure('(?:m|mtrs?|met(?:re|er)s?)', 'm');
const singleMillimetres = figure('mm', 'mm');
/** "300H x 200W x 150D", or "600W 800D" where W cannot mean watts. */
const side =
  (letter: 'H' | 'W' | 'D'): Reader =>
  (text, context) => {
    const between = context.attributes.has('Power') ? '\\s*[x×,]\\s*' : '(?:\\s*[x×,]\\s*|\\s+)';
    const size = '\\d+(?:\\.\\d+)?\\s?(?:mm)?\\s?[HWD](?:mm)?\\b';
    const group = text.match(new RegExp(`(?<![\\d.,])${size}(?:${between}${size}){1,2}`, 'i'))?.[0];
    if (!group) return undefined;
    const sides = [...group.matchAll(/(\d+(?:\.\d+)?)\s?(?:mm)?\s?([HWD])/gi)];
    const letters = sides.map((m) => m[2].toUpperCase());
    if (new Set(letters).size !== letters.length) return null;
    const match = sides[letters.indexOf(letter)];
    return match && `${Number(match[1])} mm`;
  };
const degrees = one(
  new RegExp(`${NUM}\\s?(?:°|deg(?:rees?)?\\b)(?!\\s?(?:C\\b|tilt|swivel|rotat|adjust))`, 'gi'),
  (m) => `${Number(m[1])}°`,
);
/** A description has other angles too ("90° tilt"), so there it must say beam. */
const beamAngle: Reader = (text, context) =>
  context.from === 'name'
    ? degrees(text, context)
    : one(
        /(\d+)\s?(?:°|deg(?:rees?)?)\s?beam|\bbeam\b[^.;\d]{0,25}(\d+)\s?(?:°|deg)/gi,
        (m) => `${m[1] ?? m[2]}°`,
      )(text, context);

// ── Every reader, by attribute name ───────────────────────────────────────────

export const READERS: Record<string, Reader> = {
  'Voltage type': voltageType,
  'Rated voltage': ratedVoltage,
  'Coil or control voltage': coilOnly(volts),
  'Coil or control voltage type': coilOnly(voltageType),
  'Voltage rating (U0/U)': one(
    /\b(0\.6\s?\/\s?1\s?kV|450\s?\/\s?750\s?V|250\s?\/\s?440\s?V|300\s?\/\s?500\s?V)\b/gi,
    (m) => m[1].replace(/\s/g, '').replace(/k?v$/i, (unit) => (unit.length > 1 ? ' kV' : ' V')),
  ),
  'Rated current': amps,
  'Fluorescent rating (AX)': figure('AX', 'AX'),
  'Breaking capacity': figure('kA', 'kA'),
  'Residual current (trip sensitivity)': figure('mA', 'mA'),
  Power: first(kilowatts, watts),
  'Motor or output power': kilowatts,
  'Battery capacity': figure('Ah', 'Ah'),
  'Number of poles': poles,
  'Number of phases': one(/\b(1|3|single|three)[\s-]?ph(?:ase)?\b/gi, (m) =>
    /^(1|single)$/i.test(m[1]) ? '1' : '3',
  ),
  'Trip curve': one(/\b([BCDK])[\s-]?curve\b|\bcurve\s([BCDK])\b/gi, (m) =>
    (m[1] ?? m[2]).toUpperCase(),
  ),
  'RCD type': one(/\btype\s(AC|A|F|B)\b/gi, (m) => m[1].toUpperCase()),
  'Fuse class': one(/\b([gG][gG]|aM|gPV|aR)\b/g, (m) => (/^gg$/i.test(m[1]) ? 'gG' : m[1])),
  'Contacts, normally open (NO)': contacts('NO'),
  'Contacts, normally closed (NC)': contacts('NC'),
  'Contacts, changeover (CO)': contacts('CO'),

  'IP rating': one(/\bIP\s?(\d[\dX])\b/gi, (m) => `IP${m[1].toUpperCase()}`),
  'Impact rating (IK)': one(/\bIK\s?(\d{2})\b/gi, (m) => `IK${m[1]}`),

  'Conductor size': conductorSize,
  'Number of cores': cores,
  'Earth core included': yesIf(/\d\s?(?:C|cores?)?\s?(?:\+|&)\s?E(?:arth)?\b|\b\d{1,2}G\d/i),
  'Number of pairs or triads': one(/(?<![\d./])(\d{1,3})\s?(?:pr|pairs?)\b/gi, (m) => m[1]),
  // "7/0.67", also written "7/067".
  Stranding: one(
    /(?<![\d./])(\d{1,3})\s?\/\s?(?:(\d?\.\d{1,3})|(\d)(\d\d))(?!\s?k?V|\d)/gi,
    (m) => `${m[1]}/${Number(m[2] ?? `${m[3]}.${m[4]}`).toFixed(2)}`,
  ),
  'Insulation temperature rating': one(/\b(?:V|X)-?(75|90|105|110)(?!\d)/gi, (m) => `${m[1]} °C`),
  'Insulation material': first(
    cableLayers(1),
    cableLayer('insulation', 'insulated'),
    // XLPE is only ever the insulation.
    (text, context) => (context.from === 'name' && /\bXLPE\b/i.test(text) ? 'XLPE' : undefined),
  ),
  'Sheath material': first(cableLayers(2), cableLayer('sheath', '(?:sheath|sheathed)')),
  'Conductor material': (text, context) =>
    context.from === 'name'
      ? pick([
          [/\b(alumini?um|AL)\b/, 'Aluminium'],
          [/\b(copper|CU)\b/i, 'Copper'],
        ])(text)
      : one(
          /\b(copper|alumini?um)\s(?:stranded\s|core\s)?conductors?\b|\bconductors?:[^;:]{0,40}?\b(copper|alumini?um)\b|\bannealed (copper)\b/gi,
          (m) => (/^c/i.test(m[1] ?? m[2] ?? m[3]) ? 'Copper' : 'Aluminium'),
        )(text, context),
  Armour: pick([[/\b(SWA|steel wire armou?red)\b/i, 'Steel wire (SWA)']]),
  'Low smoke zero halogen': yesIf(/\b(LS[ZO0]H|LS0H|low smoke zero halogen|halogen[\s-]free)\b/i),
  'Core colour': (text, context) =>
    context.attributes.has('Number of cores') ? null : colour(text, context),
  'Sheath colour': (text, context) =>
    context.attributes.has('Core colour') ? null : colour(text, context),
  'Cable category': one(
    /\bcat(?:egory)?\.?\s?(5e|6a|6|7a|7|8)\b/gi,
    (m) => `Cat ${m[1].toLowerCase().replace('6a', '6A').replace('7a', '7A')}`,
  ),
  Screened: one(/\b(?:([SFU])[\s/-]?)?([FU]TP|STP)\b/gi, (m) =>
    (m[1] ? `${m[1]}/${m[2]}` : m[2]).toUpperCase(),
  ),
  'Fibre type': one(/\b(O[SM]\s?[1-5])\b/gi, (m) => m[1].toUpperCase().replace(/\s/, '')),
  'Number of fibres': one(
    /(?<![\d./])(\d{1,3})\s?(?:fib(?:re|er)s?|F|cores?)(?![a-z0-9])/gi,
    (m) => m[1],
  ),
  'Wire gauge': one(
    /(?<![\d./])(\d{1,2})\s?AWG\b|\bAWG\s?(\d{1,2})\b/gi,
    (m) => `${m[1] ?? m[2]} AWG`,
  ),

  Colour: colour,
  Material: material,
  'Number of gangs': one(/(?<![\d./])(\d{1,2})\s?(?:G|gangs?)(?![a-z0-9])/gi, (m) => m[1]),
  'Horizontal or vertical': pick([
    [/\b(horizontal|horiz)\b/i, 'Horizontal'],
    [/\b(vertical|vert)\b/i, 'Vertical'],
  ]),
  'Switch type': (text) =>
    /\b1\s?\/\s?2[\s-]?way\b/i.test(text)
      ? '1-way or 2-way'
      : pick([
          [/\b1[\s-]?way\b/i, '1-way'],
          [/\b2[\s-]?way\b/i, '2-way'],
          [/\bintermediate\b/i, 'Intermediate'],
        ])(text),

  'Lamp base': one(/\b(E27|E14|E40|B22d?|B15d?|GU10|GU5\.3|GU4|G13|GX53|R7s|G9|G4)\b/gi, (m) =>
    m[1]
      .toUpperCase()
      .replace(/^(B\d\d)D$/, '$1')
      .replace('R7S', 'R7s'),
  ),
  'Lamp shape': one(
    /\b(A60|G45|G80|G95|G125|C35|ST64|MR16|MR11|R[58]0|R63|PAR\d\d|T8|T5)\b/gi,
    (m) => m[1].toUpperCase(),
  ),
  'Colour temperature': first(
    settings(String.raw`[2-6]\d00`, 'K', 'K'),
    // "3000, 4000 or 6000K" is several, so it gives none.
    one(
      /(?<![\d./-])([2-6]\d00)(?:\s?K(?![a-z0-9])|(?=\s?(?:,|or)\s?[2-6]\d00))/gi,
      (m) => `${m[1]} K`,
    ),
  ),
  'Colour temperature selectable': (text, context) =>
    /\btri[\s-]?(colou?r|col|cct)\b|\b[35]\s?CCT\b|[2-6]\d00\s?K?\s?\/\s?[2-6]\d00/i.test(text) ||
    // Names shorten it to "Tri" or "CCT"; in a description CCT is just the colour temperature.
    (context.from === 'name'
      ? /\b(tri|CCT)\b/i.test(text)
      : /\b(selectable|switchable|adjustable) (CCT|colou?r temperature)|CCT\W? ?(selectable|switch)/i.test(
          text,
        ))
      ? 'Yes'
      : undefined,
  'Light output': figure('(?:lm|lumens?)', 'lm'),
  'Beam angle': beamAngle,
  Dimmable: (text, context) => {
    if (/\b(non[\s-]?dim(mable)?|n\/dim|not dimmable)\b/i.test(text)) return 'No';
    // "Dim" in a description can be short for dimensions.
    return (context.from === 'name' ? /\bdim(mable)?\b/i : /\bdimmable\b/i).test(text)
      ? 'Yes'
      : undefined;
  },

  Length: metres,
  'Nominal size': singleMillimetres,
  Height: side('H'),
  Width: side('W'),
  Depth: side('D'),
  Angle: degrees,
  'Thread size': one(/\b(M\d{1,2}(?:\.5)?)(?:\s?x\s?\d+(?:\.\d+)?)?(?:mm)?\b/g, (m) => m[1]),
  'Rack units': one(/(?<![\d./])(\d{1,2})\s?RU\b/gi, (m) => `${m[1]} RU`),
  'Pack size': one(
    /\b(?:pack|pkt|pk|box|bag)\s?(?:of\s?)?\(?(\d{1,3}(?:,\d{3})+|\d{1,5})(?![\d.]|\s?mm)\b|(?<![\d./,])(\d{1,5})\s?(?:pack|pkt|pk|pcs|pce)\b|\[(\d{1,5})\]\s?(?:pack|pk|pairs)/gi,
    (m) => String(Number((m[1] ?? m[2] ?? m[3]).replace(/,/g, ''))),
  ),
};

/**
 * Readers whose word can mean something else in running text ("available in
 * white", "suits 20mm conduit"), so only the item's name is trusted.
 */
export const NAME_ONLY = new Set([
  'Colour',
  'Core colour',
  'Sheath colour',
  'Material',
  'Conductor size',
  'Number of cores',
  'Earth core included',
  'Number of gangs',
  'Number of poles',
  'Switch type',
  'Horizontal or vertical',
  'Length',
  'Nominal size',
  'Thread size',
  'Pack size',
  'Angle',
  'Cable category',
  'Number of fibres',
  'Power',
  // Descriptions mention the armoured version of an unarmoured cable.
  'Armour',
]);
