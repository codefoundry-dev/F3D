import {
  END,
  first,
  NUM,
  one,
  pick,
  type Read,
  type ReadContext,
  type Reader,
} from './material-attribute-readers';

/**
 * Trade shorthand: short forms in an item's name that have one meaning on
 * certain types only. "25mm" is the thread of a locknut but the length of a
 * bolt; "C-32A" on a breaker is its trip curve and its current. Each rule names
 * the types it holds for, and only the name is read.
 */
interface Rule {
  types: RegExp;
  read: Reader;
}

const ANY = /./;
const rule = (types: RegExp, read: Reader): Rule => ({ types, read });
const always =
  (value: string): Reader =>
  () =>
    value;
/** The label of the first pattern in the text: the list goes from narrow to wide. */
const firstOf =
  (options: [RegExp, string][]): Reader =>
  (text) =>
    options.find(([pattern]) => pattern.test(text))?.[1];

// ── Types ─────────────────────────────────────────────────────────────────────

const BREAKER = /^(Miniature circuit breaker|Residual Current Earth leakage)/;
const MCCB = /^(Power circuit breaker MCCB|Tripping unit for power circuit breaker)/;
const CONTACTOR = /^(Power contactor AC switching|Combination of contactors)/;
/** A solid state relay's name leads with the voltage it switches. */
const COIL = /contactor|^(?!Solid state).*relay/i;
const LUG = /\blugs?\b/i;
const BOLT = /^Bolt$/;
const FLEX = /^(Control|Flexible|Instrumentation|Multicore Circular|Data Cable)$/;
const DRILL = /^(Drill|Spade Drill Bit|Hole saw)$/;
const BOX = /enclosure|Adaptable Boxes|Surface Mounting Box|Small distribution board/i;
const OUTLET = /^(GPO|Surface Socket)$/;
const SWITCHGEAR_PLATE = /^(Grid Cover Plate|GPO|Light Switch|Switch Mechs|Blank Adaptor)/;
const PIN_AND_SOCKET = /^(Industrial (socket|plug|coupling)|Round socket plug)/;
const FIBRE_LEAD = /^Fibre optic patch cord/;
const CONTACT_MAKER = /relay|contact block|switch|contactor for distribution/i;

// ── Sizes ─────────────────────────────────────────────────────────────────────

const mm = (value: string) => `${Number(value.replace(',', '.'))} mm`;
const mm2 = (value: string) => `${Number(value.replace(',', '.'))} mm²`;

/** "300 X 4.8mm" or "360mm 4.6mm" on a cable tie: the long side and the short one. */
const tieSide =
  (side: 'long' | 'short'): Reader =>
  (text) => {
    const pairs = [
      ...text.matchAll(
        /(?<![\d./])(\d+(?:\.\d+)?)\s?(?:mm)?\s?(?:x|\s)\s?(\d+(?:\.\d+)?)\s?mm(?![a-z0-9])/gi,
      ),
    ];
    if (pairs.length !== 1) return undefined;
    const sides = [Number(pairs[0][1]), Number(pairs[0][2])].sort((a, b) => a - b);
    // A tie is many times longer than wide; anything else is another size.
    if (sides[1] < sides[0] * 5) return undefined;
    return `${side === 'long' ? sides[1] : sides[0]} mm`;
  };

/**
 * "300X200X150" on a box. Makers do not agree on which of the first two is the
 * width, so those are read only when they are equal; the last is the depth.
 */
const boxSide =
  (side: 'H' | 'W' | 'D'): Reader =>
  (text) => {
    const lettered = [
      ...text.matchAll(/(?<![a-z])([HWD])\s?(\d{2,4}(?:\.\d)?)(?=\s?(?:mm)?(?:\s?x|\W|$))/gi),
    ];
    if (lettered.length > 1) {
      const letters = lettered.map((m) => m[1].toUpperCase());
      if (new Set(letters).size !== letters.length) return null;
      const match = lettered[letters.indexOf(side)];
      return match && mm(match[2]);
    }
    const size = String.raw`(\d{2,4}(?:\.\d)?)\s?(?:mm)?`;
    const sizes = [
      ...text.matchAll(
        new RegExp(
          String.raw`(?<![\d./x])${size}\s?x\s?${size}\s?x\s?${size}(?!\d|\s?x|\s?cm)`,
          'gi',
        ),
      ),
    ];
    if (sizes.length !== 1) return undefined;
    const [, a, b, c] = sizes[0];
    if (side === 'D') return mm(c);
    return a === b ? mm(a) : undefined;
  };

const METRIC_THREADS = new Set(['12', '16', '20', '25', '32', '40', '50', '63', '75']);
const metricThread = one(/\bM(\d{1,2})\b/gi, (m) => `M${m[1]}`);
/** Glands and locknuts are sold by thread, so "20mm" is M20. */
const threadFromSize = one(/(?<![\d./x-])(\d{2})\s?mm(?![a-z0-9²])/gi, (m) =>
  METRIC_THREADS.has(m[1]) ? `M${m[1]}` : undefined,
);

/** A bit's diameter comes before its length: "8mm X 120mm". */
const bitDiameter: Reader = (text, context) =>
  /\b(arbou?rs?|sets?|kit|pack|pce|piece|adaptor)\b/i.test(text)
    ? undefined
    : first(
        one(/(?<![\d./x-])(\d{1,3}(?:\.\d{1,2})?)\s?(?:mm)?\s?x\s?\d{2,4}\s?(?:mm)?\b/gi, (m) =>
          mm(m[1]),
        ),
        one(/(?<![\d./x])(\d{1,3}(?:\.\d{1,2})?)\s?mm\b/gi, (m) => mm(m[1])),
      )(text, context);

/** The inch sizes ceiling fans are made in. */
const INCH_SWEEP: Record<string, string> = {
  36: '910',
  42: '1070',
  44: '1120',
  48: '1220',
  50: '1270',
  52: '1320',
  54: '1370',
  56: '1420',
  60: '1520',
  72: '1830',
};
const ceilingFanSweep = first(
  one(/(?<![\d./])(\d{2})\s?(?:"|''|”|in\b|inch)/gi, (m) =>
    Object.hasOwn(INCH_SWEEP, m[1]) ? `${INCH_SWEEP[m[1]]} mm` : undefined,
  ),
  one(/(?<![\d./])(\d{3,4})\s?mm\b/gi, (m) => {
    const size = Number(m[1]);
    // Makers round the same inch size differently: 48" is 1200, 1219 or 1220 mm.
    const standard = Object.values(INCH_SWEEP).find((mm) => Math.abs(Number(mm) - size) <= 20);
    return size >= 400 ? `${standard ?? size} mm` : undefined;
  }),
);

// ── Counts ────────────────────────────────────────────────────────────────────

const WORD_COUNT: Record<string, string> = {
  single: '1',
  one: '1',
  double: '2',
  twin: '2',
  two: '2',
  triple: '3',
  three: '3',
  quad: '4',
  four: '4',
};
const counted = (match: RegExpMatchArray) => WORD_COUNT[match[1].toLowerCase()];
const gangWords = one(
  /\b(single|double|twin|triple|quad)\b(?!\s(?:pole|throw|insulated|sided|usb))/gi,
  counted,
);
const numberGang = one(/\b(one|two|three|four)[\s-]gang\b/gi, counted);
const poleWords = one(/\b(single|double|two|three|triple|four)[\s-]pole\b/gi, counted);
const coreWords = one(
  /\b(single|twin|two|three|four)[\s-](?:core|and earth|& earth|\+\s?e)\b/gi,
  counted,
);
/** "4P3D": four poles, three of them protected. */
const protectedPoles = one(/\b([2-4])P\s?\d[DT]\b/gi, (m) => m[1]);
const pinCount = one(/(?<![\d./])([2-7])\s?pins?\b/gi, (m) => m[1]);

/** Round or flat where the name says so; the pins of IEC 60309 are round. */
const pins: Reader = (text, context) => {
  const shaped = one(
    /(?<![\d./])([2-7])\s?(?:pin\s)?(flat|round|rd)\b/gi,
    (m) => `${m[1]} ${/^f/i.test(m[2]) ? 'flat' : 'round'} pin`,
  )(text, context);
  if (shaped !== undefined) return shaped;
  const count = pinCount(text, context);
  if (!count) return count;
  // Three pins alone can be flat or round, so it is left open.
  return Number(count) > 3 || /\bIEC\s?(60)?309\b|\bcee\b/i.test(text)
    ? `${count} round pin`
    : undefined;
};

// ── Switchgear ────────────────────────────────────────────────────────────────

/** "16A/16AX" and "10AX/16A": the plain A is the current. */
const switchAmps = one(
  /(?<![\d./])(\d{1,2})\s?A\s?\/\s?\d{1,2}\s?AX\b|\b\d{1,2}\s?AX\s?\/\s?(\d{1,2})\s?A\b/gi,
  (m) => `${m[1] ?? m[2]} A`,
);
/** "C-32A", "D 10A". */
const curveAmps = one(/\b[BCDK][\s-]?(\d{1,3}(?:\.\d)?)\s?A\b/g, (m) => `${Number(m[1])} A`);
const curveLetter = first(
  one(/\b([BCDK])(?:[\s-]?curve\b|[\s-]?\d{1,3}(?:\.\d)?\s?A\b)/g, (m) => m[1]),
  one(/\b\d{1,3}\s?A\s([BCDK])\b(?!\s?\d)/g, (m) => m[1]),
);

const tripUnit = first(
  one(/\b(TM-?[DG])\b/gi, (m) => m[1].toUpperCase().replace('-', '')),
  one(/\bTM\d{2,3}(D|G)\b/gi, (m) => `TM${m[1].toUpperCase()}`),
  one(/\b\d{2,4}\s?A\s([2-7]\.[0-3]\s?(?:EM|[AEMPH])?)(?![\d.a-z])/gi, (m) =>
    m[1].toUpperCase().replace(/\s/g, ''),
  ),
  one(/\b\d{1,4}(?:\.\d+)?\s?A\s(MA)\b/g, (m) => m[1]),
  firstOf([
    [/\bbasic electronic\b/i, 'Basic electronic'],
    [/\bmag(netic)? only\b/i, 'Magnetic only'],
    [/\btherm(al)?[\s/-]?mag(netic)?\b/i, 'Thermal magnetic'],
  ]),
);

/** On a contactor or relay an extra-low, AC or DC voltage is the one that drives the coil. */
const CONTROL_VOLTS =
  /(?<![\d./x×-]|\d,|\d\s)(\d{1,3})\s?V(?:olts?)?\s?(AC\/DC|AC|DC)?(?![a-z0-9]|\s?[/-]\s?\d)/gi;
const coilVolts = first(
  // Said outright: "240/415VAC Control", "240VAC Control".
  one(
    /(?<![\d./-])(\d{2,3}(?:\s?[/-]\s?\d{2,3})?)\s?V(?:AC|DC)?\s(?:control|coil)\b/gi,
    (m) => `${m[1].replace(/\s/g, '')} V`,
  ),
  one(CONTROL_VOLTS, (m) => (m[2] || Number(m[1]) <= 60 ? `${m[1]} V` : undefined)),
);
const coilType = one(CONTROL_VOLTS, (m) => m[2]?.toUpperCase());

/** "1N/O", "2 N/C". */
const slashContacts = (letter: 'O' | 'C'): Reader =>
  one(new RegExp(`(?<![\\d.])(\\d)\\s?(?:x\\s?)?N\\/?${letter}(?![a-z/])`, 'gi'), (m) => m[1]);
const changeovers = first(
  one(/(?<![\d.])(\d)\s?C\/?O(?![a-z])/gi, (m) => m[1]),
  firstOf([
    [/\bSPDT\b/i, '1'],
    [/\bDPDT\b/i, '2'],
    [/\b3PDT\b/i, '3'],
    [/\b4PDT\b/i, '4'],
  ]),
);
/** On a four pole contactor "2NO+2NC" are its poles, not auxiliary contacts. */
const auxiliary =
  (read: Reader): Reader =>
  (text, context) =>
    CONTACTOR.test(context.type) && /\b4\s?P\b/i.test(text) ? undefined : read(text, context);
/** A contact set that names the other kind only has none of this one. */
const noneWhen =
  (other: Reader): Reader =>
  (text, context) =>
    other(text, context) ? '0' : undefined;

const mainContacts: Reader = (text, context) =>
  /\b4\s?P\b/i.test(text)
    ? (slashContacts('O')(text, context) ?? '4')
    : one(/(?<![\d.])([1-3])\s?P(?:oles?)?\b/gi, (m) => m[1])(text, context);
const ac3Amps: Reader = (text, context) =>
  /\bAC-?1\b/i.test(text)
    ? undefined
    : one(new RegExp(`${NUM}\\s?A(?:mps?)?${END}`, 'gi'), (m) => `${Number(m[1])} A`)(
        text,
        context,
      );

/** "2,2kW", as European makers write it, and ".75kW". */
const commaKilowatts = one(
  /(?<![\d.,/-])(\d{1,3}(?:[.,]\d{1,2})?|\.\d{1,2})\s?kW(?![a-z0-9])/gi,
  (m) => `${Number(m[1].replace(',', '.'))} kW`,
);
/** "400V/480V", "380/415V", "480VAC". */
const mains = first(
  one(
    /(?<![\d.])(\d{3})\s?V?\s?(?:AC)?\s?[/-]\s?(\d{3})(?![\d.])(?=\s?V|\s?$|\s(?!mm|hz|kW))/gi,
    (m) =>
      Number(m[2]) > Number(m[1]) && Number(m[1]) >= 110 && Number(m[2]) <= 690
        ? `${m[1]}/${m[2]} V`
        : undefined,
  ),
  one(new RegExp(`${NUM}\\s?V(?:\\s?AC|\\s?DC)?${END}`, 'gi'), (m) => `${Number(m[1])} V`),
);

// ── Cable and lugs ────────────────────────────────────────────────────────────

const lugSize = first(
  // "1.5-2.5 6mm": a range of conductors, then the hole.
  one(
    /(?<![\w.]|\d\/)(\d{0,2}(?:\.\d{1,2})|\d{1,2})(?:\s?mm(?:2|²))?\s?-\s?(\d{1,2}(?:\.\d{1,2})?)(?:\s?mm(?:2|²)|\s\d{1,2}\s?mm\b)/gi,
    (m) => `${Number(m[1])}-${Number(m[2])} mm²`,
  ),
  one(/(?<![\d./x-])(\d{1,3}(?:\.\d)?)\s?mm\s?(?:2|²|sq)(?![a-z0-9])/gi, (m) => mm2(m[1])),
  one(
    /(?<![\d./x-])(\d{1,3}(?:\.\d)?)\s?mm(?!\s?(?:hole|stud|stalk|palm|wide|long|pin|spade)|[a-z0-9²])/gi,
    (m) => mm2(m[1]),
  ),
);
/** "1.0-2.6mm2": the range of conductors a terminal takes. */
const sizeRange = one(
  /(?<![\d./])(\d{1,3}(?:\.\d{1,2})?)\s?-\s?(\d{1,3}(?:\.\d{1,2})?)\s?mm(?:2|²)/gi,
  (m) => `${Number(m[1])}-${Number(m[2])} mm²`,
);
const studSize = one(/(?<![\d./])(\d{1,2}(?:\.\d)?)\s?mm\s(?:hole|stud)\b|\bM(\d{1,2})\b/gi, (m) =>
  mm(m[1] ?? m[2]),
);
/** A link from one conductor to another: both sizes, in the order written. */
const linkSizes: Reader = (text) => {
  if (/\bstalk\b/i.test(text)) return undefined;
  // "25-16mm2": a reducing link.
  const reducing = text.match(/(?<![\w.])(\d{1,3})-(\d{1,3})\s?mm(?:2|²)/i);
  if (reducing) return `${reducing[1]} / ${reducing[2]} mm²`;
  const sizes = [...text.matchAll(/(?<![\d./])(\d{1,3})\s?mm(?:2|²)?(?![a-z0-9])/gi)];
  return sizes.length === 2 ? `${sizes[0][1]} / ${sizes[1][1]} mm²` : undefined;
};
/** A terminal's size is in its model: "WDU 2.5", "TERMINAL THROUGH 2.5MM". */
const terminalSize = first(
  one(/(?<![\d./x-])(\d{1,3}(?:\.\d{1,2})?)\s?mm(?:2|²)/gi, (m) => mm2(m[1])),
  one(/\b(?:WDU|WDK|WPE|ZDU|ZPE|PDU|UT|PT)\s?(\d{1,3}(?:[.,]\d)?)(?![\d.])/g, (m) => mm2(m[1])),
  one(/(?<![\d./x-])(\d{1,3}(?:\.\d)?)\s?mm\b(?!\s?(?:wide|thick|pitch|long|high))/gi, (m) =>
    mm2(m[1]),
  ),
);

/** Sizes cable is made in, so "18 G 1.00" is read and "3 X 100" is not. */
const CABLE_SIZES = new Set([
  0.22, 0.34, 0.5, 0.75, 1, 1.5, 2.5, 4, 6, 10, 16, 25, 35, 50, 70, 95, 120, 150, 185, 240,
]);
/** "4 X 0.75", "18 G 1.00": conductors by size; G says one of them is the earth. */
const coresBySize = (
  format: (count: number, withEarth: boolean, size: string) => string | undefined,
): Reader =>
  one(
    /(?<![\d./])(\d{1,2})\s?([GX])\s?(\d{1,3}(?:[.,]\d{1,2})?)(?:\s?mm(?:2|²)?)?(?![\d/.]|[a-z])/gi,
    (m) =>
      CABLE_SIZES.has(Number(m[3].replace(',', '.')))
        ? format(Number(m[1]), m[2].toUpperCase() === 'G', m[3])
        : undefined,
  );

// ── Connectors ────────────────────────────────────────────────────────────────

const PLUG = '(LC|SC|ST|FC|MPO|MTP|E2000)(?:[\\s/]?[AU]PC)?';
/** "SC-LC" and "LC-SC" are the same lead, so the two ends are put in order. */
const leadEnd =
  (end: 0 | 1): Reader =>
  (text) => {
    const match = text.match(new RegExp(`\\b${PLUG}\\s?(?:-|/|to)\\s?${PLUG}\\b`, 'i'));
    return match ? [match[1], match[2]].map((plug) => plug.toUpperCase()).sort()[end] : undefined;
  };
const singlePlug = one(new RegExp(`\\b${PLUG}\\b`, 'gi'), (m) => m[1].toUpperCase());
const hdmiBothEnds: Reader = (text) =>
  /\bHDMI\b/i.test(text) &&
  !/\b(DVI|VGA|RCA|USB|adapt\w*|display\s?port|DP|balun|splitter|cat\s?\d\w*|ext\w*)\b/i.test(text)
    ? 'HDMI'
    : undefined;

// ── Finish and material ───────────────────────────────────────────────────────

const finish = firstOf([
  [
    /\b316L?\b.*\bstainless|\bstainless.*\b(?:grd?|grade)?\s?316L?\b|\bs\/steel.*\b316L?\b|\bs\/?s\s?316|\b316L?\s?s\/?s/i,
    'Stainless steel 316',
  ],
  [/\b304\b.*\bstainless|\bstainless.*\b304\b|\bs\/?s\s?304|\b304\s?s\/?s/i, 'Stainless steel 304'],
  [/\b(stainless|s\/s(teel)?|s\/steel)\b/i, 'Stainless steel'],
  [/\b(hot\s?-?dip(ped)?|hdg|hg)\b/i, 'Hot dip galvanised'],
  [/\b(galvabond|gb)\b/i, 'Pre-galvanised'],
  [/\b(zinc|zp|z\/p)\b/i, 'Zinc plated'],
  [/\b(nickel\W*plated brass|brass\W*nickel\W*plated)\b/i, 'Nickel plated brass'],
  [/\bpowder\s?coat(ed)?\b/i, 'Powder coated'],
  [/\banodi[sz]ed\b/i, 'Anodised'],
  [/\b(galvani[sz]ed|gal)\b/i, 'Galvanised'],
]);
const fixingFinish = first(
  finish,
  firstOf([
    [/\bnylon\b/i, 'Nylon'],
    [/\bbrass\b/i, 'Brass'],
  ]),
);

// ── Ranges and kinds ──────────────────────────────────────────────────────────

/** Switch and outlet ranges sold in Australia, the narrower name first. */
const SERIES = firstOf(
  [
    'Excel Life',
    'Excel',
    'Iconic Styl',
    'Iconic Essence',
    'Iconic',
    'C2000',
    'Pro Series',
    'Saturn Zen',
    'Saturn',
    'Linea',
    'Finesse',
    'Silhouette',
    'Allure',
    'Arteor',
    'Classic',
    'Strato',
    'Solis',
    'Como',
    'E-Mec',
    'E-Com',
    'E-Ded',
    'Powermesh',
    'Standard Series',
    '30 Series',
    '56 Series',
    '66 Series',
  ].map((label): [RegExp, string] => [
    new RegExp(`\\b${label.replace(' ', '\\s?')}\\b`, 'i'),
    label,
  ]),
);

/** The kind of product within a type, from the words its names use. */
const KINDS: [RegExp, [RegExp, string][]][] = [
  [
    /^(Ceiling wall luminaire|Downlight spot floodlight|Batten luminaire|Floor luminaire)$/,
    [
      [/\b(kit|diffuser|bracket|trim|cover|frame) only\b|\breplacement\b/i, 'Accessory'],
      [/\btrack\s?light\b/i, 'Tracklight'],
      [/\bflood\s?light\b/i, 'Floodlight'],
      [/\bspot\s?light\b/i, 'Spotlight'],
      [/\b(down\s?light|d\/light)\b/i, 'Downlight'],
      [/\bstep\s?light\b/i, 'Step light'],
      [/\boyster\b/i, 'Oyster'],
      [/\b(bunker|bulkhead)\b/i, 'Bunker or bulkhead'],
      [/\bwall light\b/i, 'Wall light'],
      [/\bin\s?ground\b/i, 'Inground light'],
      [/\bpanel\b/i, 'Panel'],
      [/\bprofile\b/i, 'Profile'],
      [/\b(floor lamp|lamp floor)\b/i, 'Floor lamp'],
    ],
  ],
  [
    /^Light ribbon hose strip$/,
    [
      [/\b(diffuser|profile|channel|clips?|end cap|connector|bracket)\b/i, 'Accessory'],
      [/\bstrip\s?light|\bled strip\b/i, 'Strip light'],
    ],
  ],
  [
    /^Couplers$/,
    [
      // Sold as a coupling, an adaptor and a bush: one fitting.
      [/\bplain (to|-) screw/i, 'Plain to screwed adaptor'],
      [/\bbell\s?mouth\b/i, 'Bell mouth'],
      [/\bbush\b/i, 'Bush'],
      [/\badapt[eo]r\b/i, 'Adaptor'],
      [/\bcoupl(ing|er)\b/i, 'Coupling'],
    ],
  ],
  [
    /^Bracket for cable support system$/,
    [
      [/\bcantilever\b/i, 'Cantilever bracket'],
      [/\bsplice\b/i, 'Splice plate'],
      [/\bfascia\b/i, 'Fascia bracket'],
      [/\brafter\b/i, 'Rafter bracket'],
      [/\bhook\b/i, 'Hook'],
      [/\bclamp\b/i, 'Clamp'],
      [/\bbracket\b/i, 'Bracket'],
      [/\bplate\b/i, 'Plate'],
    ],
  ],
  [
    /^Labelling material$/,
    [
      [/\btest\s?tags?\b|\bt\/t\b/i, 'Test tag'],
      [/\b(tape|mmx)\b/i, 'Label tape'],
      [/\btags?\b/i, 'Tag'],
      [/\bmarkers?\b/i, 'Marker'],
      [/\b(labels?|stickers?)\b/i, 'Label'],
      [/\bribbons?\b/i, 'Ribbon'],
    ],
  ],
  [
    /^Drill$/,
    [
      [/\bsds[\s-]?max\b/i, 'SDS Max bit'],
      [/\bsds\b/i, 'SDS Plus bit'],
      [/\bmasonry\b/i, 'Masonry bit'],
      [/\bjobber\b/i, 'Jobber drill'],
      [/\bstep\b/i, 'Step drill'],
    ],
  ],
  [
    /^Warning sign and labels$/,
    [
      [/\btags?\b/i, 'Tag'],
      [/\btape\b/i, 'Tape'],
      [/\b(labels?|stickers?|vinyl)\b/i, 'Label'],
      [/\bsigns?\b/i, 'Sign'],
    ],
  ],
  [
    /^Modular connector$/,
    [
      [/\bplugs?\b/i, 'Plug'],
      [/\b(jacks?|keystone|outlets?|modules?|sockets?)\b/i, 'Jack'],
    ],
  ],
  [
    /^Blank Adaptor Bezel Dolly Knob$/,
    [
      [/\bdolly\b/i, 'Dolly'],
      [/\bknob\b/i, 'Knob'],
      [/\bbezel\b/i, 'Bezel'],
      [/\badapt[eo]r\b/i, 'Adaptor'],
      [/\bblank\b/i, 'Blank'],
    ],
  ],
  [
    /^Nut$/,
    [
      [/\block\s?nuts?\b/i, 'Locknut'],
      [/\bwing\b/i, 'Wing nut'],
      [/\b(hex|hexagonal|hexagon|din 934)\b/i, 'Hex nut'],
    ],
  ],
  [
    /^Washer$/,
    [
      [/\bspring\b/i, 'Spring washer'],
      [/\bmud\s?guard\b/i, 'Mudguard washer'],
      [/\bserrated\b/i, 'Serrated washer'],
      [/\bseal(ing)?\b/i, 'Sealing washer'],
      [/\bflat\b/i, 'Flat washer'],
    ],
  ],
  [
    /^Power cord$/,
    [
      // Two IEC ends: makers call the same lead an extension, a jumper or a power cable.
      [/\bC(14|20)\b/i, 'IEC to IEC lead'],
      [/\bextension\b|\bext lead\b/i, 'Extension lead'],
      [/\b(iec|appliance)\b/i, 'Appliance cord'],
    ],
  ],
  [
    /^(Exhaust Fan|Window Wall Exhaust Fan)$/,
    [
      [
        /\b(grille?|louvre|cowl|fascia)( kit)? only\b|^(grille?|louvre|fascia)\b/i,
        'Fascia or grille',
      ],
      [/\b(body|motor) only\b/i, 'Fan body'],
      [/\bfans?\b/i, 'Fan'],
    ],
  ],
  [
    /^Crimp splices for (copper|aluminium) conductor/,
    [
      [/\bbi-?metal/i, 'Bi-metal link'],
      [/\breducing\b/i, 'Reducing link'],
      [/\blink\b/i, 'Link'],
      [/\b(stalk|splice)\b/i, 'Splice'],
    ],
  ],
  [
    /^Network cabinet accessories$/,
    [
      [/\bshel(f|ves)\b/i, 'Shelf'],
      [/\bcable man/i, 'Cable management'],
      [/\bblank/i, 'Blanking panel'],
      [/\bfan\b/i, 'Fan unit'],
      [/\btray\b/i, 'Tray'],
    ],
  ],
  [
    /^Fire detector$/,
    [
      [/\bheat\b/i, 'Heat alarm'],
      [/\bsmoke\b|\bphoto/i, 'Smoke alarm'],
    ],
  ],
  [
    /^Protective glove$/,
    [
      [/\b(insulated|insulating|class\s?\d)\b/i, 'Insulating glove'],
      [/\bcut\b/i, 'Cut resistant glove'],
      [/\b(leather|skin)\b/i, 'Leather glove'],
    ],
  ],
  [
    /^Cable entry sleeve$/,
    [
      [/\bdektite\b/i, 'Roof flashing'],
      [/\bgrommets?\b/i, 'Grommet'],
      [/\bbush(ings?|es)?\b/i, 'Bush'],
    ],
  ],
  [
    /^Adhesive tape$/,
    [
      [/\bmastic\b/i, 'Mastic tape'],
      [/\bduct\b/i, 'Duct tape'],
      [/\b(rubber|self[\s-]?amalgamating)\b/i, 'Rubber tape'],
      [/\b(insulation|electrical|pvc|ins)\b/i, 'PVC insulation tape'],
    ],
  ],
];

// ── The rules, by attribute name ──────────────────────────────────────────────

const RULES: Record<string, Rule[]> = {
  'Type of item': KINDS.map(([types, options]) => rule(types, firstOf(options))),
  'Lamp shape': [
    rule(
      /lamp/i,
      pick([
        [/\b(candle|c35)\b/i, 'C35'],
        [/\b(stick|t38)\b/i, 'Stick'],
        [/\b(fancy round|g45)\b/i, 'G45'],
        [/\b(gls|a55|a60)\b/i, 'A60'],
        [/\bbi-?pin\b/i, 'Bi-pin'],
      ]),
    ),
  ],
  'Product series or range': [rule(SWITCHGEAR_PLATE, SERIES)],

  Length: [
    rule(/^Cable tie$/, tieSide('long')),
    rule(
      BOLT,
      one(/\bM?\d{1,2}(?:\.\d)?\s?(?:mm)?\s?x\s?(\d{1,3})(?:\s?mm)?(?![\d/."x-])/gi, (m) =>
        mm(m[1]),
      ),
    ),
    rule(
      /^Batten luminaire$/,
      one(/(?<![\d./x-])(\d{3,4})\s?mm\b/gi, (m) => mm(m[1])),
    ),
  ],
  Width: [rule(/^Cable tie$/, tieSide('short')), rule(BOX, boxSide('W'))],
  Height: [rule(BOX, boxSide('H'))],
  Depth: [rule(BOX, boxSide('D'))],
  'Thread size': [
    rule(BOLT, metricThread),
    rule(/gland|^Nut$|sleeve for installation tubes/i, first(metricThread, threadFromSize)),
  ],
  'Nominal size': [
    // Conduit fittings are sized by the conduit, which has the same figure as the thread.
    rule(/hose|sleeve for installation|^Couplers$|Bends/i, (text, context) =>
      /\d\s?mm\b/i.test(text) ? undefined : one(/\bM(\d{2})\b/gi, (m) => mm(m[1]))(text, context),
    ),
  ],
  Angle: [
    // "90 Bend", "45 Degre Bend"; an elbow is a right angle.
    rule(
      /Bend|Elbow/i,
      one(/(?<![\d./])(22\.5|30|45|60|90)\s?(?:bend|degre|D\b)/gi, (m) => `${m[1]}°`),
    ),
    rule(/^Conduit Elbows/, always('90°')),
  ],
  'Cutting diameter': [rule(DRILL, bitDiameter)],
  'Size before shrinking': [
    rule(
      /^Heatshrink/,
      first(
        // A bag of assorted sizes has no one size.
        (text) => (/\b(assorted|assortment|kit)\b/i.test(text) ? null : undefined),
        // "22/11mm" and "4-8mm": the larger one is before shrinking.
        one(
          /(?<![\d./])(\d{1,3}(?:\.\d)?)\s?(?:mm)?\s?[-/]\s?(\d{1,3}(?:\.\d{1,2})?)\s?mm\b/gi,
          (m) => `${Math.max(Number(m[1]), Number(m[2]))} mm`,
        ),
        one(/(?<![\d./-])(\d{1,3}(?:\.\d)?)\s?mm\b/gi, (m) => mm(m[1])),
      ),
    ),
  ],
  'Blade sweep': [
    rule(/^Ceiling Fan/, ceilingFanSweep),
    rule(
      /Fan/,
      one(/(?<![\d./])(\d{3,4})\s?mm\b/gi, (m) => (Number(m[1]) >= 400 ? mm(m[1]) : undefined)),
    ),
  ],
  'Fan or duct size': [
    rule(
      ANY,
      one(/(?<![\d./x-])(\d{3})\s?mm\b/gi, (m) => mm(m[1])),
    ),
  ],
  'Fuse size': [
    rule(
      /fuse/i,
      first(
        one(/(?<![\d./])(\d{1,2}(?:\.\d)?)\s?x\s?(\d{2,3})\s?(?:mm)?\b/gi, (m) =>
          Number(m[1]) < Number(m[2]) ? `${m[1].replace(/^10\.3$/, '10')} x ${m[2]} mm` : undefined,
        ),
        one(/\b(?:nh|din)\s?size\s?(0{1,3}|\d)\b/gi, (m) => `NH ${m[1]}`),
      ),
    ),
  ],

  'Number of gangs': [rule(ANY, numberGang), rule(OUTLET, gangWords)],
  'Number of poles': [
    rule(MCCB, protectedPoles),
    rule(ANY, poleWords),
    // One pin is the earth, and the fifth is the neutral.
    rule(
      /^Round socket plug/,
      one(/(?<![\d./])([345])\s?pins?\b/gi, (m) => ({ 3: '2', 4: '3', 5: '3 + N' })[m[1]]),
    ),
  ],
  'Number of pole spaces': [
    rule(
      /^(Small distribution board|Distributor assembly)/,
      one(/(?<![\d./x])(\d{1,3})\s?(?:P|poles?)\b/gi, (m) => (Number(m[1]) > 4 ? m[1] : undefined)),
    ),
  ],
  'Pin layout': [rule(PIN_AND_SOCKET, pins)],

  'Rated current': [
    rule(/switch|mech/i, switchAmps),
    rule(BREAKER, curveAmps),
    rule(
      MCCB,
      one(/\bTM(\d{2,3})[DG]\b/gi, (m) => `${m[1]} A`),
    ),
    rule(
      /fuse/i,
      one(/(?<![\d./-])(\d{2,3})\s?mA\b/gi, (m) => `${Number(m[1]) / 1000} A`),
    ),
  ],
  'Trip curve': [rule(BREAKER, curveLetter)],
  'Trip unit': [rule(MCCB, tripUnit)],
  'Coil or control voltage': [rule(COIL, coilVolts)],
  'Coil or control voltage type': [rule(COIL, coilType)],
  'Contacts, normally open (NO)': [
    rule(CONTACT_MAKER, auxiliary(slashContacts('O'))),
    rule(/^Switching relay/, noneWhen(changeovers)),
    rule(/^Auxiliary contact block/, noneWhen(slashContacts('C'))),
  ],
  'Contacts, normally closed (NC)': [
    rule(CONTACT_MAKER, auxiliary(slashContacts('C'))),
    rule(/^Switching relay/, noneWhen(changeovers)),
    rule(/^(Auxiliary contact block|Installation contactor)/, noneWhen(slashContacts('O'))),
  ],
  'Contacts, changeover (CO)': [rule(CONTACT_MAKER, changeovers)],
  'Main contacts, normally open': [rule(CONTACTOR, mainContacts)],
  'Rated current at AC-3': [rule(CONTACTOR, ac3Amps)],
  'Motor or output power': [rule(ANY, commaKilowatts)],
  'Supply voltage': [rule(/converter|safety|monitoring relay/i, mains)],
  Power: [
    rule(
      /luminaire|floodlight/i,
      one(/(?<![\d./x])(\d{1,2})\s?x\s?(\d{1,3}(?:\.\d)?)\s?W(?:atts?)?(?![a-z0-9])/gi, (m) =>
        m[1] === '1' ? `${Number(m[2])} W` : `${m[1]} x ${Number(m[2])} W`,
      ),
    ),
  ],

  'Conductor size': [
    rule(/^Crimp splices/, first(linkSizes, lugSize)),
    rule(LUG, lugSize),
    rule(/copper terminals/i, sizeRange),
    rule(/terminal block/i, terminalSize),
    rule(
      FLEX,
      coresBySize((_count, _withEarth, size) => mm2(size)),
    ),
  ],
  'Stud or hole size': [rule(LUG, studSize)],
  'Number of cores': [
    rule(
      FLEX,
      coresBySize((count, withEarth) => String(withEarth ? count - 1 : count)),
    ),
    rule(/^Figure 8$/, always('2')),
    rule(ANY, coreWords),
  ],
  'Earth core included': [
    rule(
      ANY,
      firstOf([
        [/\bno earth\b/i, 'No'],
        [/(?:\d\s?C|\bcores?|\btwin)\s?(?:\+|&|and)\s?e(?:arth)?\b/i, 'Yes'],
        // One core cannot hold an earth beside it.
        [/(?<![\d./])1\s?C(?:ore)?\b|\bsingle core\b|\bS\/C\b/i, 'No'],
      ]),
    ),
    rule(
      FLEX,
      coresBySize((_count, withEarth) => (withEarth ? 'Yes' : undefined)),
    ),
  ],
  Grouping: [
    rule(
      ANY,
      pick([
        [/\d\s?(?:pr|pairs?)\b/i, 'Pairs'],
        [/\d\s?(?:triads?|triples?)\b/i, 'Triads'],
        [/\d\s?quads?\b/i, 'Quads'],
        [/\d\s?(?:c|cores?)\b/i, 'Cores'],
      ]),
    ),
  ],
  'Number of pairs or triads': [
    rule(
      ANY,
      one(/(?<![\d./])(\d{1,3})\s?(?:triads?|triples?)\b/gi, (m) => m[1]),
    ),
  ],
  'Connector, end 1': [
    rule(FIBRE_LEAD, leadEnd(0)),
    rule(/^(Pigtail|Fibre optic coupler)$/, singlePlug),
    rule(/^AV lead/, hdmiBothEnds),
  ],
  'Connector, end 2': [rule(FIBRE_LEAD, leadEnd(1)), rule(/^AV lead/, hdmiBothEnds)],

  'Surface finish': [rule(ANY, finish)],
  'Material and finish': [rule(ANY, fixingFinish)],
  Material: [
    rule(
      /^Crimp splices/,
      firstOf([[/\bbi-?metal|(?=.*\balumini?um)(?=.*\bcopper)/i, 'Aluminium and copper']]),
    ),
    rule(
      BOX,
      firstOf([
        [/\babs\b/i, 'ABS'],
        [/\b(grp|fibreglass)\b/i, 'GRP'],
        [/\bpolyester\b/i, 'Polyester'],
        [/\bs\/?s\s?(316|304)|\b(316|304)L\b/i, 'Stainless steel'],
      ]),
    ),
    rule(
      /glove/i,
      firstOf([
        [/\bnitrile\b/i, 'Nitrile'],
        [/\blatex\b/i, 'Latex'],
      ]),
    ),
  ],
  Colour: [
    rule(/^Cable tie$/, firstOf([[/\bnatural\b/i, 'Natural']])),
    // Matt white and matt black, as the switch makers shorten them.
    rule(
      SWITCHGEAR_PLATE,
      firstOf([
        [/\bmw\b/i, 'White'],
        [/\bmb\b/i, 'Black'],
      ]),
    ),
  ],
  'Operating element': [
    rule(
      ANY,
      firstOf([
        [/\bkey\b/i, 'Key'],
        [/\btoggle\b/i, 'Toggle'],
        [/\broll(er)?\splunger\b/i, 'Roller plunger'],
        [/\b(roll(er)?\s?(lev(er)?|crank))\b/i, 'Roller lever'],
        [/\bplunger\b/i, 'Plunger'],
        [/\b(push\s?button|p\/b)\b/i, 'Push button'],
        [/\brotary\b/i, 'Rotary'],
        [/\blever\b/i, 'Lever'],
      ]),
    ),
  ],
  'Emergency fitting type': [
    rule(
      /^Emergency luminaire$/,
      firstOf([
        [/\bexit\b/i, 'Exit sign'],
        [/\bbatten\b/i, 'Batten'],
        [/\bspitfire\b/i, 'Spitfire'],
        [/\boyster\b/i, 'Oyster'],
        [/\b(twin|floodlight)\b/i, 'Twin head'],
        [/\bdownlight\b/i, 'Downlight'],
      ]),
    ),
  ],
  'Model or version': [
    rule(
      /^Saddle clamp/,
      firstOf([
        [/\bhalf\b/i, 'Half saddle'],
        [/\b(full|double)\b/i, 'Full saddle'],
      ]),
    ),
    rule(
      /^Motor starter/,
      firstOf([
        [/\brevers/i, 'Reversing'],
        [/\bstar\W?delta\b/i, 'Star delta'],
        [/\bsoft\b/i, 'Soft starter'],
        [/\b(dol|direct on\W?line)\b/i, 'Direct on line'],
      ]),
    ),
  ],
};

/** What the shorthand in the item's name says, or undefined when it says nothing. */
export function readShorthand(attribute: string, name: string, context: ReadContext): Read {
  if (!Object.hasOwn(RULES, attribute)) return undefined;
  for (const { types, read } of RULES[attribute]) {
    if (!types.test(context.type)) continue;
    const value = read(name, context);
    if (value !== undefined) return value;
  }
  return undefined;
}
