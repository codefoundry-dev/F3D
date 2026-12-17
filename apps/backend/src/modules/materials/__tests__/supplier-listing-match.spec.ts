import {
  applyVerdict,
  buildJudgePrompt,
  canBecomeItem,
  CatalogueMatchIndex,
  compareManufacturers,
  findAlternativePairs,
  findSureMatch,
  type MatchItem,
  type MatchListing,
  nameTokens,
  needsJudging,
  normalizeBarcode,
  normalizeManufacturer,
  normalizePartNumber,
  parseJudgeResponse,
  scoreCandidates,
  suggestPackQuantity,
} from '../supplier-listing-match';

const listing = (over: Partial<MatchListing> = {}): MatchListing => ({
  id: 'l-1',
  supplierId: 'v-1',
  supplierCode: 'SUP-1',
  productName: null,
  manufacturer: null,
  manufacturerPartNumber: null,
  barcode: null,
  sellingUnit: null,
  ...over,
});

const item = (id: string, over: Partial<MatchItem> = {}): MatchItem => ({
  id,
  name: 'Item',
  manufacturer: null,
  manufacturerPartNumber: null,
  barcode: null,
  categoryName: 'Uncategorised',
  subCategory: null,
  description: null,
  ...over,
});

const MCB = {
  categoryName: 'Power Distribution',
  subCategory: 'Miniature circuit breaker MCB',
} as const;
const GPO = { categoryName: 'Switches Plugs Sockets', subCategory: 'GPO' } as const;

describe('normalising', () => {
  it('compares part numbers without spacing, case and punctuation', () => {
    expect(normalizePartNumber(' 750-880/040 001 ')).toBe('750880040001');
    expect(normalizePartNumber('pdl.56sw-320')).toBe(normalizePartNumber('PDL 56SW320'));
    expect(normalizePartNumber(null)).toBe('');
  });

  it('reads a barcode as digits without leading zeros, and refuses what is not one', () => {
    expect(normalizeBarcode('0 12345 67890 5')).toBe('12345678905');
    expect(normalizeBarcode('012345678905')).toBe(normalizeBarcode('0012345678905'));
    expect(normalizeBarcode('SD-3044VA')).toBeNull();
    expect(normalizeBarcode('1234567')).toBeNull();
    expect(normalizeBarcode(null)).toBeNull();
  });

  it('reduces a manufacturer to the name that identifies it', () => {
    expect(normalizeManufacturer('Clipsal by Schneider Electric')).toBe('clipsal');
    expect(normalizeManufacturer('APEC Cables Pty Ltd')).toBe('apec cables');
    expect(normalizeManufacturer('  WAGO ')).toBe('wago');
    expect(normalizeManufacturer(null)).toBe('');
  });

  it('treats a longer spelling of the same maker as the same, and a missing one as unknown', () => {
    expect(compareManufacturers('wago', 'wago terminals')).toBe('same');
    expect(compareManufacturers('schneider electric', 'schneider')).toBe('same');
    expect(compareManufacturers('clipsal', 'hpm')).toBe('different');
    expect(compareManufacturers('wago', 'wagon wheels')).toBe('different');
    expect(compareManufacturers('', 'hpm')).toBe('unknown');
  });

  it('keeps decimals whole in a name', () => {
    expect(nameTokens('Building Wire 2.5mm² Red, 100M')).toEqual([
      'building',
      'wire',
      '2.5mm2',
      'red',
      '100m',
    ]);
  });
});

describe('findSureMatch', () => {
  it('attaches on the same barcode', () => {
    const index = new CatalogueMatchIndex([item('m-1', { barcode: '4055143349765' })]);

    expect(findSureMatch(listing({ barcode: '04055143349765' }), index)).toEqual({
      kind: 'ATTACH',
      materialId: 'm-1',
      method: 'BARCODE',
    });
  });

  it('attaches on the same manufacturer and part number, however the part number is written', () => {
    const index = new CatalogueMatchIndex([
      item('m-1', { manufacturer: 'Wago Terminals', manufacturerPartNumber: '750-880/040-001' }),
      item('m-2', { manufacturer: 'Wago Terminals', manufacturerPartNumber: '750-881' }),
    ]);

    const result = findSureMatch(
      listing({ manufacturer: 'WAGO', manufacturerPartNumber: '750 880 / 040.001' }),
      index,
    );

    expect(result).toEqual({ kind: 'ATTACH', materialId: 'm-1', method: 'MANUFACTURER_PART' });
  });

  it('never attaches to another manufacturer with the same part number', () => {
    const index = new CatalogueMatchIndex([
      item('m-1', { manufacturer: 'HPM', manufacturerPartNumber: 'XL770' }),
    ]);

    expect(
      findSureMatch(listing({ manufacturer: 'Clipsal', manufacturerPartNumber: 'XL770' }), index),
    ).toEqual({ kind: 'NONE' });
  });

  it('holds a barcode match for a person when the item names a different manufacturer', () => {
    const index = new CatalogueMatchIndex([
      item('m-1', { manufacturer: 'IPD Group', barcode: '4055143349765' }),
    ]);

    const result = findSureMatch(
      listing({ manufacturer: 'Mean Well', barcode: '4055143349765' }),
      index,
    );

    expect(result).toEqual({
      kind: 'HOLD',
      candidates: [
        {
          materialId: 'm-1',
          relation: 'SAME',
          confidence: 0.9,
          reason: 'BARCODE_OTHER_MANUFACTURER',
        },
      ],
    });
  });

  it('holds the listing when the barcode and the part number point at different items', () => {
    const index = new CatalogueMatchIndex([
      item('m-1', { barcode: '4055143349765' }),
      item('m-2', { manufacturer: 'WAGO', manufacturerPartNumber: '750-8207' }),
    ]);

    const result = findSureMatch(
      listing({
        manufacturer: 'WAGO',
        manufacturerPartNumber: '750-8207',
        barcode: '4055143349765',
      }),
      index,
    );

    expect(result.kind).toBe('HOLD');
    expect(result.kind === 'HOLD' && result.candidates.map((c) => c.materialId).sort()).toEqual([
      'm-1',
      'm-2',
    ]);
  });

  it('holds the listing when the catalogue already has the product twice', () => {
    const index = new CatalogueMatchIndex([
      item('m-1', { manufacturer: 'WAGO', manufacturerPartNumber: '750-8207' }),
      item('m-2', { manufacturer: 'WAGO', manufacturerPartNumber: '7508207' }),
    ]);

    expect(
      findSureMatch(listing({ manufacturer: 'WAGO', manufacturerPartNumber: '750-8207' }), index)
        .kind,
    ).toBe('HOLD');
  });

  it('does not treat a one- or two-character part number as an identity', () => {
    const index = new CatalogueMatchIndex([
      item('m-1', { manufacturer: 'WAGO', manufacturerPartNumber: '12' }),
    ]);

    expect(
      findSureMatch(listing({ manufacturer: 'WAGO', manufacturerPartNumber: '12' }), index),
    ).toEqual({ kind: 'NONE' });
  });
});

describe('scoreCandidates', () => {
  it('keeps a very similar product from another manufacturer as an alternative, never as the same item', () => {
    const index = new CatalogueMatchIndex([
      item('m-1', {
        name: 'Weatherproof Isolator 35A IP66 440V 4 Pole',
        manufacturer: 'Trader',
        manufacturerPartNumber: 'HPISW435',
      }),
    ]);

    const scored = scoreCandidates(
      listing({
        productName: '4C | Weatherproof Isolator 4 Pole 440V 35A IP66',
        manufacturer: '4Cabling',
        manufacturerPartNumber: '040.000.0200',
      }),
      index,
    );

    expect(scored.same).toEqual([]);
    expect(scored.alternatives).toEqual([
      expect.objectContaining({ materialId: 'm-1', relation: 'ALTERNATIVE', reason: 'NAME' }),
    ]);
  });

  it('does not offer an alternative that differs in a rating or a size', () => {
    const index = new CatalogueMatchIndex([
      item('m-1', { name: 'Weatherproof Isolator 63A IP66 440V 4 Pole', manufacturer: 'Trader' }),
    ]);

    const scored = scoreCandidates(
      listing({
        productName: 'Weatherproof Isolator 4 Pole 440V 35A IP66',
        manufacturer: '4Cabling',
      }),
      index,
    );

    expect(scored.alternatives).toEqual([]);
  });

  it('does not offer an alternative in another colour (FOR-416)', () => {
    const index = new CatalogueMatchIndex([
      item('m-1', { name: 'Patch Lead Cat6 10M Orange', manufacturer: 'MSS' }),
      item('m-2', { name: 'Patch Lead Cat6 10M Grey', manufacturer: 'Panduit' }),
      item('m-3', { name: 'Patch Lead Cat6 10M', manufacturer: 'Cabac' }),
    ]);

    const scored = scoreCandidates(
      listing({ productName: 'Patch Lead Cat6 10M Gray', manufacturer: 'Access' }),
      index,
    );

    // "Gray" is grey; a name with no colour says nothing against it.
    expect(scored.alternatives.map((a) => a.materialId).sort()).toEqual(['m-2', 'm-3']);
  });

  it('is not a candidate at all when the same manufacturer gives two part numbers', () => {
    const index = new CatalogueMatchIndex([
      item('m-1', {
        name: 'Controller PROFIBUS Slave',
        manufacturer: 'WAGO',
        manufacturerPartNumber: '750-833',
      }),
    ]);

    const scored = scoreCandidates(
      listing({
        productName: 'Controller PROFIBUS Slave; Ext. Temperature',
        manufacturer: 'WAGO',
        manufacturerPartNumber: '750-833/025-000',
      }),
      index,
    );

    expect(scored.same).toEqual([]);
    expect(scored.alternatives).toEqual([]);
  });

  it("finds an item whose part number is written in the listing's name", () => {
    const index = new CatalogueMatchIndex([
      item('m-1', {
        name: 'Junction Box Shallow 20mm 1 Way Entry',
        manufacturer: 'Tripac Distribution',
        manufacturerPartNumber: 'JB1-20',
      }),
      item('m-2', { name: 'Junction Box Shallow 25mm 1 Way Entry', manufacturer: 'Tripac' }),
    ]);

    const scored = scoreCandidates(
      listing({ supplierCode: 'X9', productName: 'Junction Box 20mm Shallow 1 Way JB1-20' }),
      index,
    );

    expect(scored.same[0]).toEqual({
      materialId: 'm-1',
      relation: 'SAME',
      confidence: 0.8,
      reason: 'PART_IN_NAME',
    });
  });

  it("finds an item whose part number is the supplier's own code", () => {
    const index = new CatalogueMatchIndex([
      item('m-1', {
        name: 'Corrugated Conduit 25mm X 50M Orange Heavy Duty',
        manufacturer: 'Tripac Distribution',
        manufacturerPartNumber: 'CCO2550',
      }),
    ]);

    const scored = scoreCandidates(
      listing({ supplierCode: 'CCO2550', productName: 'Conduit Corrugated 25mm X 50mtr Orange' }),
      index,
    );

    expect(scored.same[0]).toEqual(
      expect.objectContaining({ materialId: 'm-1', reason: 'SUPPLIER_CODE_IS_PART' }),
    );
  });

  it('ignores an all-digit supplier code that happens to be the part number of something else', () => {
    const index = new CatalogueMatchIndex([
      item('m-1', {
        name: 'Regular Tape 75mm Black',
        manufacturer: 'Brady',
        manufacturerPartNumber: '55303',
      }),
    ]);

    const scored = scoreCandidates(
      listing({ supplierCode: '55-303', productName: 'Infrared Motion Sensor White 360 Deg' }),
      index,
    );

    expect(scored.same).toEqual([]);
  });

  it('scores on the words when that is all there is, and drops what is not close', () => {
    const index = new CatalogueMatchIndex([
      item('m-1', { name: 'Coupling 25mm Grey', manufacturer: 'Tripac' }),
      item('m-2', { name: 'Motion Sensor White', manufacturer: 'Matelec' }),
    ]);

    const scored = scoreCandidates(listing({ productName: 'Coupling Grey 25mm Plain' }), index);

    expect(scored.same.map((c) => c.materialId)).toEqual(['m-1']);
    expect(scored.same[0].reason).toBe('NAME');
    expect(scored.same[0].confidence).toBeGreaterThanOrEqual(0.5);
  });

  it('sends a word-only score to the model, and not one that rests on a part number', () => {
    const index = new CatalogueMatchIndex([
      item('m-1', { name: 'Coupling 25mm Grey', manufacturerPartNumber: 'TC25X' }),
    ]);

    expect(
      needsJudging(
        scoreCandidates(listing({ productName: 'Plain Coupling Grey 25mm Screwed' }), index),
      ),
    ).toBe(true);
    expect(
      needsJudging(scoreCandidates(listing({ productName: 'Coupling Grey 25mm TC25X' }), index)),
    ).toBe(false);
    expect(
      needsJudging(scoreCandidates(listing({ productName: 'Ceiling Rose White' }), index)),
    ).toBe(false);
  });
});

describe('the model verdict', () => {
  const l = listing({ productName: 'Coupling Grey 25mm', manufacturer: 'Uniquip' });
  const shortlist = [
    item('m-1', { name: 'Coupling 25mm Grey' }),
    item('m-2', { name: 'Coupling 25mm Grey', manufacturer: 'Tripac' }),
  ];
  const batch = [{ listing: l, shortlist }];

  it('shows the model each listing with its numbered candidates', () => {
    const prompt = buildJudgePrompt(batch);

    expect(prompt).toContain('LISTING 1: Coupling Grey 25mm [manufacturer: Uniquip]');
    expect(prompt).toContain('   2. Coupling 25mm Grey [manufacturer: Tripac]');
  });

  it('reads a well-formed answer and drops what names no real listing or candidate', () => {
    const verdicts = parseJudgeResponse(
      {
        matches: [
          { listing: 1, same: 1, confidence: 0.92, alternatives: [2, 1, 9] },
          { listing: 7, same: 1, confidence: 1, alternatives: [] },
          { listing: 1, same: 2, confidence: 1, alternatives: [] },
        ],
      },
      batch,
    );

    expect(verdicts).toEqual([
      {
        listingId: 'l-1',
        sameMaterialId: 'm-1',
        confidence: 0.92,
        alternativeMaterialIds: ['m-2'],
      },
    ]);
    expect(
      parseJudgeResponse({ matches: [{ listing: 1, same: 5, confidence: 1 }] }, batch),
    ).toEqual([]);
    expect(parseJudgeResponse('nonsense', batch)).toEqual([]);
  });

  it("replaces the word score with the model's, and drops the look-alikes it passed over", () => {
    const scored = {
      same: [
        { materialId: 'm-1', relation: 'SAME' as const, confidence: 0.6, reason: 'NAME' as const },
        { materialId: 'm-9', relation: 'SAME' as const, confidence: 0.55, reason: 'NAME' as const },
      ],
      alternatives: [],
      shortlist,
      closest: 0.6,
    };

    const result = applyVerdict(l, scored, {
      listingId: 'l-1',
      sameMaterialId: 'm-1',
      confidence: 0.9,
      alternativeMaterialIds: [],
    });

    expect(result.same).toEqual([
      { materialId: 'm-1', relation: 'SAME', confidence: 0.9, reason: 'AI' },
    ]);
  });

  it('turns a "same" from a different manufacturer into an alternative', () => {
    const result = applyVerdict(
      l,
      { same: [], alternatives: [], shortlist, closest: 0.6 },
      { listingId: 'l-1', sameMaterialId: 'm-2', confidence: 0.95, alternativeMaterialIds: [] },
    );

    expect(result.same).toEqual([]);
    expect(result.alternatives).toEqual([
      { materialId: 'm-2', relation: 'ALTERNATIVE', confidence: 0.95, reason: 'AI' },
    ]);
  });

  it('keeps a part-number candidate whatever the model said, and leaves nothing when it picks none', () => {
    const scored = {
      same: [
        {
          materialId: 'm-1',
          relation: 'SAME' as const,
          confidence: 0.7,
          reason: 'SUPPLIER_CODE_IS_PART' as const,
        },
        { materialId: 'm-2', relation: 'SAME' as const, confidence: 0.6, reason: 'NAME' as const },
      ],
      alternatives: [],
      shortlist,
      closest: 0.7,
    };

    const result = applyVerdict(l, scored, {
      listingId: 'l-1',
      sameMaterialId: null,
      confidence: 0,
      alternativeMaterialIds: ['m-1'],
    });

    expect(result.same.map((c) => c.materialId)).toEqual(['m-1']);
    // m-1 names no manufacturer, so nothing says it is another maker's product.
    expect(result.alternatives).toEqual([]);
  });
});

describe('canBecomeItem', () => {
  it('needs a manufacturer, a part number and a name', () => {
    const full = {
      productName: 'Controller',
      manufacturer: 'WAGO',
      manufacturerPartNumber: '750-833',
    };

    expect(canBecomeItem(listing(full))).toBe(true);
    expect(canBecomeItem(listing({ ...full, manufacturer: null }))).toBe(false);
    expect(canBecomeItem(listing({ ...full, manufacturerPartNumber: 'A1' }))).toBe(false);
    expect(canBecomeItem(listing({ ...full, productName: ' ' }))).toBe(false);
  });
});

describe('suggestPackQuantity', () => {
  it.each([
    ['Building Wire 2.5mm² Red 100M DRUM', { quantity: 100, sellingUnit: 'drum', baseUnit: 'm' }],
    [
      '50mm Corrugated Conduit Heavy Duty Orange 10 meter/roll',
      { quantity: 10, sellingUnit: 'roll', baseUnit: 'm' },
    ],
    ['Cat6 UTP Cable Blue 305m Box', { quantity: 305, sellingUnit: 'box', baseUnit: 'm' }],
    [
      'Quick Connect Surface Socket 10A - 10 Pack',
      { quantity: 10, sellingUnit: 'pack', baseUnit: 'ea' },
    ],
    ['Cable Ties 200mm Black Bag of 100', { quantity: 100, sellingUnit: 'bag', baseUnit: 'ea' }],
    ['Wall Plugs Red PK50', { quantity: 50, sellingUnit: 'pack', baseUnit: 'ea' }],
  ])('reads "%s"', (name, expected) => {
    expect(suggestPackQuantity(name)).toEqual(expected);
  });

  it.each([
    'Socket Outlet 4Pin IP66 500V 20A',
    'Coupling 25mm Grey TC25',
    'Junction Box 25mm 2 Way',
    '1 Pack Mounting Kit',
    '',
  ])('suggests nothing for "%s"', (name) => {
    expect(suggestPackQuantity(name)).toBeNull();
  });
});

describe('findAlternativePairs (FOR-416)', () => {
  const units = (entries: Array<[string, string]>) => new Map(entries);

  it('pairs very similar items from two manufacturers, both ways round', async () => {
    const index = new CatalogueMatchIndex([
      item('m-1', { name: 'Clipsal Switch 1 Gang 10A White', manufacturer: 'Clipsal' }),
      item('m-2', { name: 'Switch 1 Gang 10A White', manufacturer: 'HPM' }),
    ]);

    const pairs = await findAlternativePairs(
      index,
      units([
        ['m-1', 'ea'],
        ['m-2', 'ea'],
      ]),
    );

    // The maker's name in the item name does not count against the pair.
    expect(pairs).toEqual(
      expect.arrayContaining([
        { materialId: 'm-1', alternativeId: 'm-2', similarity: 1 },
        { materialId: 'm-2', alternativeId: 'm-1', similarity: 1 },
      ]),
    );
    expect(pairs).toHaveLength(2);
  });

  it('never pairs one manufacturer with itself, an item with no manufacturer, or two Base Units', async () => {
    const index = new CatalogueMatchIndex([
      item('m-1', { name: 'Switch 1 Gang 10A White', manufacturer: 'Clipsal' }),
      item('m-2', { name: 'Switch 1 Gang 10A White', manufacturer: 'Clipsal by Schneider' }),
      item('m-3', { name: 'Switch 1 Gang 10A White', manufacturer: null }),
      item('m-4', { name: 'Switch 1 Gang 10A White', manufacturer: 'HPM' }),
    ]);

    const pairs = await findAlternativePairs(
      index,
      units([
        ['m-1', 'ea'],
        ['m-2', 'ea'],
        ['m-3', 'ea'],
        ['m-4', 'pack'],
      ]),
    );

    expect(pairs).toEqual([]);
  });

  it('does not pair items that differ in a figure or a colour, or are not alike enough', async () => {
    const index = new CatalogueMatchIndex([
      item('m-1', { name: 'Switch 1 Gang 10A White', manufacturer: 'Clipsal' }),
      item('m-2', { name: 'Switch 2 Gang 10A White', manufacturer: 'HPM' }),
      item('m-3', { name: 'Switch 1 Gang 10A Black', manufacturer: 'Legrand' }),
      item('m-4', {
        name: 'Switch 1 Gang 10A White Weatherproof IP56 Surface Mount',
        manufacturer: 'Hager',
      }),
    ]);

    const pairs = await findAlternativePairs(
      index,
      units(['m-1', 'm-2', 'm-3', 'm-4'].map((id) => [id, 'ea'])),
    );

    expect(pairs).toEqual([]);
  });

  it('keeps an item to its best few alternatives', async () => {
    const makers = ['Clipsal', 'HPM', 'Legrand', 'Hager', 'Schneider', 'ABB'];
    const index = new CatalogueMatchIndex(
      makers.map((maker, i) =>
        item(`m-${i}`, { name: 'Switch 1 Gang 10A White', manufacturer: maker }),
      ),
    );

    const pairs = await findAlternativePairs(index, units(makers.map((_, i) => [`m-${i}`, 'ea'])));

    // Each item names three; being named by others adds the rest of its pairs.
    const fromFirst = pairs.filter((p) => p.materialId === 'm-0').map((p) => p.alternativeId);
    expect(fromFirst).toEqual(expect.arrayContaining(['m-1', 'm-2', 'm-3']));
    expect(new Set(pairs.map((p) => `${p.materialId}|${p.alternativeId}`)).size).toBe(pairs.length);
  });
});

describe('attributes of the Material Type', () => {
  const score = (productName: string, over: Partial<MatchItem>, from: Partial<MatchListing> = {}) =>
    scoreCandidates(
      listing({ productName, ...from }),
      new CatalogueMatchIndex([item('m-1', over)]),
    );

  it('drops a look-alike with another rating, for the model too', () => {
    const name = 'Miniature Circuit Breaker (MCB) 1 Pole 25A 6kA C Curve';
    const scored = score('CIRCUIT BREAKER MINI C CURVE 50AMP 1 POLE 6KA', { name, ...MCB });

    expect(scored).toMatchObject({ same: [], alternatives: [], shortlist: [] });
    // Without a type there is nothing to compare, so the words decide.
    expect(score('CIRCUIT BREAKER MINI C CURVE 50AMP 1 POLE 6KA', { name }).same).toHaveLength(1);
  });

  it('keeps the item when the rating is only written another way, or left out', () => {
    const item = { name: 'Miniature Circuit Breaker (MCB) 1 Pole 50A 6kA C Curve', ...MCB };

    expect(score('CIRCUIT BREAKER MINI C CURVE 50AMP 1 POLE 6KA', item).same).toHaveLength(1);
    expect(score('Miniature Circuit Breaker (MCB) 6kA C Curve', item).same).toHaveLength(1);
  });

  it('keeps an item whose kind the supplier calls by another name', () => {
    const lead = { categoryName: 'Electrical Appliances', subCategory: 'Power cord' };
    const name = '3M IEC C19 TO IEC C20 POWER EXTENSION CABLE';

    expect(score('3m IEC C19 to C20 Power Cable', { name, ...lead }).same).toHaveLength(1);
    expect(score('5m IEC C19 to C20 Power Cable', { name, ...lead }).same).toHaveLength(0);
  });

  it('compares with the checked value where there is one (FOR-429)', () => {
    const name = 'MCB 1P C Curve';
    const breaker = (value: string | null) => ({
      name,
      ...MCB,
      checked: [{ name: 'Rated current', value, checkedAt: new Date() }],
    });
    const listed = 'MCB 1P 50A C Curve';

    expect(score(listed, breaker('50 A')).same).toHaveLength(1);
    expect(score(listed, breaker(null)).same).toHaveLength(1);
    expect(score(listed, breaker('25 A')).same).toHaveLength(0);
  });

  it('asks a person when the part number agrees and an attribute does not', () => {
    const scored = score(
      'MCB 1P 50A C Curve',
      { name: 'MCB 1P 25A C Curve', manufacturerPartNumber: 'MCN150', ...MCB },
      { manufacturerPartNumber: 'MCN-150' },
    );

    expect(scored.same).toEqual([
      { materialId: 'm-1', relation: 'SAME', confidence: 0.6, reason: 'PART_NUMBER' },
    ]);
  });

  describe('between items', () => {
    const pairsOf = async (a: Partial<MatchItem>, b: Partial<MatchItem>) => {
      const items = [
        item('m-1', { manufacturer: 'Hager', ...a }),
        item('m-2', { manufacturer: 'ABB', ...b }),
      ];
      const units = new Map(items.map((i) => [i.id, 'ea']));
      return (await findAlternativePairs(new CatalogueMatchIndex(items), units)).length / 2;
    };

    it('does not pair two makers whose attributes differ in words only', async () => {
      const [a, b] = [
        'Power Point 10A Single Horizontal White',
        'Power Point 10A Double Horizontal White',
      ];

      expect(await pairsOf({ name: a }, { name: b })).toBe(1);
      expect(await pairsOf({ name: a, ...GPO }, { name: b, ...GPO })).toBe(0);
    });

    it('pairs names that state the figures differently when every attribute agrees', async () => {
      const a = 'Miniature Circuit Breaker (MCB) 1P 6kA C 50A 1M';
      const b = 'Miniature Circuit Breaker (MCB) 1 Pole 50A 6kA C Curve';

      expect(await pairsOf({ name: a }, { name: b })).toBe(0);
      expect(await pairsOf({ name: a, ...MCB }, { name: b, ...MCB })).toBe(1);
    });

    it('pairs items of two types only when the names are nearly the same', async () => {
      const bolt = { categoryName: 'Hardware', subCategory: 'Bolt' };
      const nut = { categoryName: 'Hardware', subCategory: 'Nut' };

      expect(
        await pairsOf(
          { name: 'Butterfly Nut Galvanised', ...nut },
          { name: 'Butterfly Nut Steel Galvanised', ...bolt },
        ),
      ).toBe(1);
      expect(
        await pairsOf(
          { name: 'Butterfly Nut Galvanised', ...nut },
          { name: 'Channel Nut Butterfly Long Galvanised', ...bolt },
        ),
      ).toBe(0);
    });
  });
});
