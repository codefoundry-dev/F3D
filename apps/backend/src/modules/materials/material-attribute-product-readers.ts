import { first, one, pick, type Reader, READERS } from './material-attribute-readers';

/**
 * Readers for attributes that belong to a few types only ("Pipe sizes" is only
 * ever a pair coil's), so the attribute itself says what the text is about. They
 * are used where the attribute is one that must match: on other types the same
 * words can mean something else. Only the item's name is read.
 */

/** The label of the first pattern in the text: the list goes from narrow to wide. */
const firstOf =
  (options: [RegExp, string][]): Reader =>
  (text) =>
    options.find(([pattern]) => pattern.test(text))?.[1];

const number = (value: string) => Number(value.replace(',', '.'));
const millimetres = one(
  /(?<![\d./x-])(\d{1,3}(?:\.\d+)?)\s?mm(?![a-z0-9²])/gi,
  (m) => `${number(m[1])} mm`,
);
const kilowatts = one(
  /(?<![\d.,/-])(\d{1,3}(?:[.,]\d{1,3})?)\s?kW(?!\s?h|[a-z0-9])/gi,
  (m) => `${number(m[1])} kW`,
);

/** The two sizes of a reducer or a reducing link: "32mm To 25mm", "M40 - M25", "150-120mm2". */
const twoSizes =
  (which: 'larger' | 'smaller' | 'second', unit: string): Reader =>
  (text) => {
    const pairs = [
      ...text.matchAll(
        /(?<![\d./-])M?(\d{1,3})\s?(?:mm(?:2|²)?)?\s?(?:-|x|to)\s?(?:female|male|copper|alumini?um)?\s?M?(\d{1,3})\s?(?:mm(?:2|²)?)?(?![\d./]|\s?deg)/gi,
      ),
    ];
    if (pairs.length !== 1) return undefined;
    const [a, b] = [Number(pairs[0][1]), Number(pairs[0][2])];
    if (a === b) return undefined;
    if (which === 'second') return `${b} ${unit}`;
    return `${which === 'larger' ? Math.max(a, b) : Math.min(a, b)} ${unit}`;
  };

const CLOTHING_SIZES: [RegExp, string][] = [
  [/\b(xxxl|3xl)\b/i, '3XL'],
  [/\b(xxl|2xl|xxtra large)\b/i, '2XL'],
  [/\b(xl|x-?large|extra large)\b/i, 'XL'],
  [/\b(small|- ?s)$|\bsmall\b/i, 'S'],
  [/\bmedium\b|[-\s]m$/i, 'M'],
  [/\blarge\b|[-\s]l$/i, 'L'],
];
const wearSize = first(
  one(/\b(?:size|sz|s)\s?-?\s?(\d{1,3}(?:\.5)?)(R?)\b/gi, (m) => `${Number(m[1])}${m[2]}`),
  firstOf(CLOTHING_SIZES),
);

const wordNumber: Record<string, string> = { one: '1', two: '2', three: '3', four: '4' };
/** "3 Way", "2Way", "Two Way". */
const ways = one(
  /(?<![\d./])(?:(\d{1,2})[\s-]?ways?|(one|two|three|four)[\s-]way)\b/gi,
  (m) => m[1] ?? wordNumber[m[2].toLowerCase()],
);

const AU_PLUG = /\baus\w*\b.*\bplug\b|\b3 pin mains plug\b/i;
/** IEC 60320 gives a lead's plug an even number (C14, C20) and its socket an odd one. */
const iecEnd = (kind: 'plug' | 'socket'): Reader =>
  one(/\bC\s?(5|7|13|14|15|19|20)\b/gi, (m) =>
    (Number(m[1]) % 2 === 0) === (kind === 'plug') ? `IEC C${m[1]}` : undefined,
  );

export const PRODUCT_READERS: Record<string, Reader> = {
  // ── Switchgear and control ────────────────────────────────────────────────
  'Overload setting range': one(
    /(?<![\d.,])(\d{1,3}(?:[.,]\d{1,2})?)\s?A?\s?(?:-|\.{2,3}|to)\s?(\d{1,3}(?:[.,]\d{1,2})?)\s?A(?:mps?)?\b/gi,
    (m) => (number(m[1]) < number(m[2]) ? `${number(m[1])}-${number(m[2])} A` : undefined),
  ),
  'Fits product or series': one(
    /\b(NSXm?\s?\d{2,3}|CVS\s?\d{2,3}|VLB\s?\d{2,4}-\d{3,4}|SLB\s?\d{2,4}-\d{3,4}|CA[78]\s?-\s?\d{1,3}|(?:LC1)?\s?TeSys\s(?:D|F|K|Deca|Giga)|iC60|C120|M580|M340|M221|M241|M251|M171|PFC[12]00|(?:Compact|Control|Micro)logix|Micro8\d0|Viking\s?3)\b/gi,
    (m) => m[1].toUpperCase().replace(/\s/g, ''),
  ),
  Diameter: first(
    (text, context) =>
      /proximity/i.test(context.type)
        ? one(/\bM(\d{1,2})\b/g, (m) => `${m[1]} mm`)(text, context)
        : undefined,
    (text, context) =>
      /proximity|loudspeaker/i.test(context.type) ? undefined : millimetres(text, context),
  ),
  'Switching distance': one(
    /\bS[NR]\s?=?\s?(\d{1,2}(?:[.,]\d)?)\s?mm\b/gi,
    (m) => `${number(m[1])} mm`,
  ),
  'Number of positions': first(
    one(/(?<![\d./])([2-5])[\s-]?pos(?:ition|itions|n)?\b/gi, (m) => m[1]),
    firstOf([
      [/\bon[\s/-]off[\s/-]on\b/i, '3'],
      [/\bon[\s/-](off|on)\b/i, '2'],
    ]),
  ),
  'Time range': one(
    /(?<![\d.])(\d*\.?\d+)\s?(S|SEC|M|MIN|H|HR|D)?\s?-\s?(\d+)\s?(S|SEC|M|MIN|HR|H|DAYS?|D)(?:S)?\b(?!\s?V)/gi,
    (m) =>
      m[2]
        ? `${Number(m[1])} ${m[2][0].toLowerCase()} to ${m[3]} ${m[4][0].toLowerCase()}`
        : undefined,
  ),
  'Timer function': pick([
    [/\b(multi[\s-]?f(u?n(ct)?\w*)?|m\/funct?)\b/i, 'Multi-function'],
    [/\bstar[\s-]?delta\b|\bstr\/del\b|\bstart delta\b/i, 'Star delta'],
    [/\b(on[\s-]delay|delay[\s-]on|dly on)\b/i, 'On delay'],
    [/\b(off[\s-]delay|delay[\s-]off|dly off)\b/i, 'Off delay'],
    [/\bflash(ing|er)\b/i, 'Flasher'],
  ]),
  Function: firstOf([
    [/\brevers?/i, 'Reversing'],
    [/\bstar[\s-]?delta\b/i, 'Star delta'],
    [/\b(soft starter|s\/start)\b/i, 'Soft starter'],
  ]),
  'Primary current': one(/(?<![\d./])(\d{2,4})\s?(?:\/|\s)\s?[15]\s?A?\b/gi, (m) => `${m[1]} A`),
  'Secondary current or output': one(
    /(?<![\d./])\d{2,4}\s?\/\s?([15])\s?A?\b/gi,
    (m) => `${m[1]} A`,
  ),
  'Power rating': first(
    one(/(?<![\d.])(\d{3,5})\s?VA\b/gi, (m) => `${Number(m[1]) / 1000} kVA`),
    one(/(?<![\d.])(\d{1,3}(?:\.\d)?)\s?kVA\b/gi, (m) => `${Number(m[1])} kVA`),
  ),
  'Output voltage': one(
    /(?<![\d./-])(\d{1,2})\s?V(?:\s?DC)?(?![a-z0-9]|\s?AC|\s?[/-]\s?\d)/gi,
    (m) => `${m[1]} V`,
  ),
  Capacitance: one(
    /(?<![\d./])(\d{1,3}(?:\.\d+)?)\s?(?:uF|µF|mfd)\b/gi,
    (m) => `${Number(m[1])} µF`,
  ),

  // ── Terminals and cable accessories ───────────────────────────────────────
  'Terminal shape': firstOf([
    [/\bbullet\b/i, 'Bullet'],
    [/\bspade male\b|\bmale (spade|tab)\b/i, 'Blade'],
    [/\b(quick connect|push[\s-]?on|receptacle|spade female)\b/i, 'Quick connect'],
    [/\bring\b/i, 'Ring'],
    [/\b(fork|spade)\b/i, 'Fork'],
    [/\b(flat blade|blade)\b/i, 'Blade'],
    [/\bpin\b/i, 'Pin'],
    [/\bpiggy\s?back\b/i, 'Piggyback'],
  ]),
  'Number of conductors or ways': first(
    one(/(?<![\d./])(\d{1,2})[\s-]?(?:conductors?|cndtr|wires?|ways?)\b/gi, (m) => m[1]),
    one(/(?<![\d./])(\d{1,2})\s?P\b/g, (m) => m[1]),
  ),
  'Number of ways or entries': ways,
  'Larger size': twoSizes('larger', 'mm'),
  'Smaller size': twoSizes('smaller', 'mm'),
  'Second conductor size': twoSizes('second', 'mm²'),
  'Tray or ladder width': one(
    /(?<![\d./x])(\d{2,3})\s?(?:mm(?!\s?(?:rad|long|hole|2))\b|W\b)/gi,
    (m) => (Number(m[1]) >= 50 ? `${m[1]} mm` : undefined),
  ),
  'Tray or ladder series or load class': one(
    /\b(?:nema|n)\s?(\d{1,2}[ABC]?)\b(?!\s?(?:and|&|\+))/gi,
    (m) => `NEMA ${m[1].toUpperCase()}`,
  ),
  'Load class': one(/\bclass\s([A-G])\b/gi, (m) => `Class ${m[1].toUpperCase()}`),
  'Screw gauge': one(
    /(?<![\d./])(\d{1,2})\s?G\b|#\s?0?(\d{1,2})\b|(?<![\d./])(\d{1,2})G?-\d{2}\b/gi,
    (m) => `${Number(m[1] ?? m[2] ?? m[3])}G`,
  ),
  'Screw or anchor diameter': first(
    one(/(?<![\d./x])(\d{1,2}(?:\.\d)?)\s?(?:mm)?\s?x\s?\d{2,3}/gi, (m) => `${Number(m[1])} mm`),
    one(/\bM(\d{1,2})\b/g, (m) => `${m[1]} mm`),
  ),

  // ── Cable ─────────────────────────────────────────────────────────────────
  'Data category': READERS['Cable category'],
  'Shield type': READERS.Screened,
  'Fibre category': first(
    firstOf([[/\bOS1\/2\b/i, 'OS1/OS2']]),
    READERS['Fibre type'],
    one(/\bG\.?(65[27])/gi, () => 'OS2'),
  ),
  'Fire rating (WS code or duration)': one(
    /\bWS\s?(\d{2,3}W?)\b/gi,
    (m) => `WS${m[1].toUpperCase()}`,
  ),
  'Overall screen': firstOf([[/\b(screened|shielded|scr?nd|braided|emc)\b/i, 'Yes']]),
  'Coax type': one(/\bRG[\s-]?(\d{1,3})/gi, (m) => `RG${m[1]}`),
  Impedance: one(/(?<![\d.])(50|75|93|150)\s?(?:ohms?|Ω)/gi, (m) => `${m[1]} Ω`),
  'Conductor diameter': one(/\b1\/(0\.\d{1,2})/g, (m) => `${Number(m[1])} mm`),
  'Male or female': pick([
    [/\bmale\b/i, 'Male'],
    [/\bfemale\b/i, 'Female'],
  ]),
  'Simplex or duplex': pick([
    [/\b(simplex|simpl)\b/i, 'Simplex'],
    [/\b(duplex|dpx)\b/i, 'Duplex'],
  ]),
  'Number of ports': one(/(?<![\d./])(\d{1,2})[\s-]?ports?\b/gi, (m) => m[1]),
  'Number of outputs': one(/(?<![\d./])(\d{1,2})[\s-]?(?:outputs?|ways?)\b/gi, (m) => m[1]),
  'Plug end': first(firstOf([[AU_PLUG, 'Australian 3 pin']]), iecEnd('plug')),
  'Socket end': iecEnd('socket'),
  'Outlets fitted': one(/(?<![\d./])(\d{1,2})[\s-]?(?:ways?|gangs?|outlets?)\b/gi, (m) => m[1]),

  // ── Safety, HVAC, solar and tools ─────────────────────────────────────────
  Size: wearSize,
  'Lens colour': firstOf([
    [/\bclear\b(?! frame)/i, 'Clear'],
    [/\b(smoke|tinted|dark)\b/i, 'Smoke'],
    [/\b(amber|yellow)\b/i, 'Amber'],
  ]),
  'Cooling capacity': first(
    one(/\bcool\s?(\d{1,2}(?:\.\d)?)\s?kW/gi, (m) => `${Number(m[1])} kW`),
    one(
      /(?<![\d./])(\d{1,2}(?:\.\d)?)\s?\/\s?\d{1,2}(?:\.\d)?\s?kW/gi,
      (m) => `${Number(m[1])} kW`,
    ),
    kilowatts,
  ),
  'Pipe sizes': one(/(\d\/\d)['"]?\s?[+-]\s?(\d\/\d)/g, (m) => `${m[1]} + ${m[2]}`),
  'Number of heat lamps': one(/(?<![\d./]|in\s?)([1-6])\s?(?:x\s?)?heat\b/gi, (m) => m[1]),
  'Load rating': one(/(?<![\d./])(\d{2,4})\s?(W|VA)\b/gi, (m) => `${m[1]} ${m[2].toUpperCase()}`),
  'Alarm sensor': firstOf([
    [/\bheat\b/i, 'Heat'],
    [/\bphoto/i, 'Photoelectric'],
  ]),
  'Power source': firstOf([
    [/\b(240|230)\s?V|\bmains\b/i, 'Mains'],
    [/\b(lithium|battery|standalone)\b/i, 'Battery'],
  ]),
  'Panel power': one(/(?<![\d.])(\d{3})\s?[WN](?:p)?\b/gi, (m) => `${m[1]} W`),
  'Frame colour': pick([
    [/\b(black|all black|full black)\b/i, 'Black'],
    [/\bsilver\b/i, 'Silver'],
  ]),
  'Inverter power': kilowatts,
  'Battery energy (kWh)': one(
    /(?<![\d./])(\d{1,3}(?:\.\d{1,2})?)\s?kWh/gi,
    (m) => `${Number(m[1])} kWh`,
  ),
  'Battery platform': one(/\b(M12|M18|MX Fuel)\b/gi, (m) => m[1].toUpperCase()),
  'Tool only or kit': pick([
    [/\b(tool only|skin)\b/i, 'Tool only'],
    [/\bkit\b/i, 'Kit'],
  ]),
  'Battery size': one(/\b(AAAA|AAA|AA|CR\d{4}|LR\d{2,4}|23A|27A|9V|C|D)\b/g, (m) => m[1]),
  'Battery chemistry': pick([
    [/\balkaline\b/i, 'Alkaline'],
    [/\blithium\b/i, 'Lithium'],
    [/\bcarbon\b/i, 'Carbon zinc'],
  ]),
  Weight: one(
    /(?<![\d./])(\d{1,4}(?:\.\d+)?)\s?(kg|gm?|oz)\b/gi,
    (m) => `${Number(m[1])} ${m[2].toLowerCase().replace('gm', 'g')}`,
  ),
  Alloy: one(/\b(?:Sn)?(\d{2})\s?\/\s?(?:Pb)?(\d{2})\b/gi, (m) => `${m[1]}/${m[2]}`),
  'Number of pieces': one(/(?<![\d./])(\d{1,3})\s?-?(?:pieces?|pce?s?)\b/gi, (m) => m[1]),
  'Number of circuits': one(/(?<![\d./])([1-3])\s?circuits?\b/gi, (m) => m[1]),
  'Tip type': pick([
    [/\b(phillips|philips|ph\s?#?\d)\b/i, 'Phillips'],
    [/\b(slotted|slot)\b/i, 'Slotted'],
    [/\b(pozi\w*|pz\s?#?\d)\b/i, 'Pozidriv'],
    [/\b(torx|t\d{2})\b/i, 'Torx'],
    [/\bhex\b/i, 'Hex'],
  ]),
  'Camera shape': pick([
    [/\bbullet\b/i, 'Bullet'],
    [/\bturret\b/i, 'Turret'],
    [/\bdome\b/i, 'Dome'],
  ]),
  'Camera resolution': one(/(?:\dx)?(?<![\d.])(\d{1,2})\s?MP\b/gi, (m) => `${m[1]} MP`),
  Gain: one(/(?<![\d.])(\d{1,2})\s?dB\b/gi, (m) => `${m[1]} dB`),
};

/**
 * Features a name mentions in one way whatever the type. Also read from the
 * name only, but at every level.
 */
export const FEATURE_READERS: Record<string, Reader> = {
  'Fuse speed': pick([
    [/\b(fast\s?blow|quick\s?blow|f\/b)\b/i, 'Fast blow'],
    [/\b(slow\s?blow|time delay|t\/delay|s\/b)\b/i, 'Slow blow'],
    [/\b(ultra\s?rapid|hi(gh)? speed)\b/i, 'High speed'],
  ]),
  'Light included': firstOf([
    [/\b(wo\/|no |without |with out )\s?(led )?light\b/i, 'No'],
    [/(\bw\/|\/w |\bwith )\s?(\w+ ){0,2}(light|led)\b/i, 'Yes'],
  ]),
  'Number of blades': one(/(?<![\d./])([2-9])\s?(?:blades?|bld)\b/gi, (m) => m[1]),
  'Motor type': pick([
    [/\bDC\b/, 'DC'],
    [/\bAC\b/, 'AC'],
  ]),
  'With sensor': firstOf([[/\bsensor\b/i, 'Yes']]),
  Duty: pick([
    [/\b(heavy duty|h\/d(uty)?|hd)\b/i, 'Heavy'],
    [/\b(medium duty|m\/d(uty)?)\b/i, 'Medium'],
    [/\b(light duty|l\/d(uty)?|ld)\b/i, 'Light'],
  ]),
  'Bend radius': one(/(?<![\d./])(\d{2,4})\s?(?:mm\s?)?(?:r|rad|radius)\b/gi, (m) => `${m[1]} mm`),
  'Conductor flexibility': firstOf([[/\b(flexible|flex)\b/i, 'Flexible']]),
  'Conductor finish': firstOf([[/\btinned\b/i, 'Tinned']]),
  'Wall type': pick([
    [/\bthin wall\b/i, 'Thin'],
    [/\bmedium wall\b/i, 'Medium'],
    [/\bheavy wall\b/i, 'Heavy'],
    [/\bdual wall\b/i, 'Dual'],
  ]),
  'Glue lined': firstOf([[/\b(glue lined|adhesive)\b/i, 'Yes']]),
  'Full thread': firstOf([[/\bfull thread\b/i, 'Yes']]),
  'Transparent cover or door': pick([
    [/\b(transparent|clear|glazed)\b/i, 'Yes'],
    [/\bopaque\b/i, 'No'],
  ]),
  'Extra switch or spare space': firstOf([
    [/\bextra (mech|space)/i, 'Spare space'],
    [/\b(extra switch(es)?|ex\s?sw)\b/i, 'Extra switch'],
  ]),
  Illuminated: firstOf([[/\b(illuminated|ill|neon)\b/i, 'Yes']]),
};
