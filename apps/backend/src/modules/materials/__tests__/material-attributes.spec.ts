import { readMaterialAttributes } from '../material-attributes';

import samples from './fixtures/material-attribute-samples.json';

/** The values read for one item, by attribute name. */
function read(
  categoryName: string,
  subCategory: string | null,
  name: string,
  description: string | null = null,
) {
  return Object.fromEntries(
    readMaterialAttributes({ categoryName, subCategory, name, description }).map((a) => [
      a.name,
      a.value,
    ]),
  );
}

const LIGHT = ['Light Fittings', 'Downlight spot floodlight'] as const;
const PATCH_LEAD = ['Data Communications', 'Patch cord copper twisted pair'] as const;
const CONTACTOR = ['Industrial', 'Power contactor AC switching'] as const;

describe('readMaterialAttributes', () => {
  it("gives the attributes of the item's type, most important first", () => {
    const attributes = readMaterialAttributes({
      categoryName: 'Cable',
      subCategory: 'Building Wire',
      name: 'Cable Building Wire 2.5mm 7/067 1C 500M Blue',
      description: null,
    });

    expect(attributes.slice(0, 2)).toEqual([
      { name: 'Conductor size', level: 'MUST', value: '2.5 mm²', checkedAt: null },
      { name: 'Core colour', level: 'MUST', value: 'Blue', checkedAt: null },
    ]);
    const levels = attributes.map((a) => a.level);
    expect(levels).toEqual([...levels].sort((a, b) => 'MCI'.indexOf(a[0]) - 'MCI'.indexOf(b[0])));
    // An attribute the text says nothing about is still listed.
    expect(attributes).toContainEqual({
      name: 'Standards',
      level: 'INFO',
      value: null,
      checkedAt: null,
    });
  });

  it('uses a checked value instead of what the text states (FOR-429)', () => {
    const checkedAt = new Date('2026-12-16T10:00:00Z');
    const attributes = readMaterialAttributes({
      categoryName: 'Cable',
      subCategory: 'Building Wire',
      name: 'Cable Building Wire 2.5mm 7/067 1C 500M Blue',
      description: null,
      checked: [
        { name: 'Conductor size', value: '4 mm²', checkedAt },
        { name: 'Core colour', value: null, checkedAt },
        { name: 'Left over from another type', value: 'x', checkedAt },
      ],
    });

    const at = checkedAt.toISOString();
    expect(attributes.slice(0, 2)).toEqual([
      { name: 'Conductor size', level: 'MUST', value: '4 mm²', checkedAt: at },
      { name: 'Core colour', level: 'MUST', value: null, checkedAt: at },
    ]);
    expect(attributes.some((a) => a.name.startsWith('Left over'))).toBe(false);
  });

  it.each([null, 'No such type', 'constructor'])('gives none for the type %s', (subCategory) => {
    expect(read('Cable', subCategory, 'Cable 2.5mm')).toEqual({});
    expect(read('Not a category', subCategory, 'Cable 2.5mm')).toEqual({});
  });

  describe('cable', () => {
    it('reads cores, earth, size and stranding', () => {
      expect(
        read('Cable', 'Control', 'Cable Control 2.5mm 7/0.67 20C+E Black Sheath'),
      ).toMatchObject({
        'Conductor size': '2.5 mm²',
        'Number of cores': '20',
        'Earth core included': 'Yes',
        Stranding: '7/0.67',
      });
      expect(read('Cable', 'Control', 'CABLE CONTROL OLFLEX CLASSIC 110 4G1,5')).toMatchObject({
        'Conductor size': '1.5 mm²',
        'Number of cores': '3',
        'Earth core included': 'Yes',
      });
    });

    it('reads green/yellow as one colour, and two colours as none', () => {
      const colour = (name: string) => read('Cable', 'Building Wire', name)['Core colour'];
      expect(colour('Cable Building Wire Earth Wire 4mm 1C Green/Yellow')).toBe('Green/yellow');
      expect(colour('Cable Building Wire 4mm Green/Yellow Black')).toBeNull();
      expect(colour('Cable Building Wire 4mm Red Black')).toBeNull();
    });

    it('reads the layers and the conductor where the text names them', () => {
      const layers = (name: string, description: string | null = null) => {
        const v = read('Cable', 'Control', name, description);
        return [v['Insulation material'], v['Sheath material'], v['Conductor material']];
      };
      expect(layers('Control Cable 1.5mm PVC/PVC Black')).toEqual(['PVC', 'PVC', null]);
      expect(
        layers('Control Cable', 'Conductor: plain copper; Insulation: XLPE ; Sheath: PVC 5V-90'),
      ).toEqual(['XLPE', 'PVC', 'Copper']);
      expect(layers('Control Cable', 'PVC V90 insulated, aluminium tape screen')).toEqual([
        'PVC',
        null,
        null,
      ]);
      expect(layers('Cable XLPE 25mm Cu')).toEqual(['XLPE', null, 'Copper']);
    });

    it('reads stranding written without its point', () => {
      const stranding = (name: string) => read('Cable', 'Building Wire', name).Stranding;
      expect(stranding('Cable Building Wire 2.5mm 7/067 1C')).toBe('7/0.67');
      expect(stranding('Cable Building Wire 25mm 19/1.35 1C')).toBe('19/1.35');
      expect(stranding('Cable Single Core 6.0mm2 0.6/1kV')).toBeNull();
    });

    it('does not take armour from a description of the armoured version', () => {
      const item = ['Cable', 'Instrumentation'] as const;
      expect(
        read(...item, 'Cable Instrument 3Pr 0.5mm', 'Steel wire armoured versions ("SWA") exist.')
          .Armour,
      ).toBeNull();
      expect(read(...item, 'Cable Instrument 3Pr 0.5mm SWA').Armour).toBe('Steel wire (SWA)');
    });
  });

  describe('lighting', () => {
    it('reads one value and several settings', () => {
      expect(read(...LIGHT, 'Downlight LED 7W 3000K 540Lm IP54 N/Dim White')).toMatchObject({
        Power: '7 W',
        'Colour temperature': '3000 K',
        'Light output': '540 lm',
        'IP rating': 'IP54',
        Dimmable: 'No',
        Colour: 'White',
      });
      expect(
        read(...LIGHT, 'Floodlight LED 200/150/100W Dim', 'CCT 3000K/4000K/5700K, 4,500 lumens'),
      ).toMatchObject({
        Power: '200 / 150 / 100 W',
        'Colour temperature': '3000 / 4000 / 5700 K',
        'Colour temperature selectable': 'Yes',
        // "4,500" is not 500.
        'Light output': null,
        Dimmable: 'Yes',
      });
    });

    it('gives no colour temperature for a choice of them', () => {
      const values = read(
        ...LIGHT,
        'Floodlight LED 50W Tri',
        'CCT selectable 3000, 4000 or 5000K.',
      );
      expect(values['Colour temperature']).toBeNull();
      expect(values['Colour temperature selectable']).toBe('Yes');
    });

    it('reads a beam angle from a description only where it says beam', () => {
      const beam = (name: string, description: string | null = null) =>
        read(...LIGHT, name, description)['Beam angle'];
      expect(beam('Downlight LED 9W 60Deg')).toBe('60°');
      expect(beam('Downlight LED 9W', '90° tilt, beam angle 24°')).toBe('24°');
      expect(beam('Downlight LED 9W', '270° swivel')).toBeNull();
    });
  });

  describe('switchgear', () => {
    it("keeps a contactor's coil voltage apart from its rated voltage", () => {
      const values = read(...CONTACTOR, 'CONTACTOR 4KW 3P 1NO+1NC 110VAC COIL');
      expect(values).toMatchObject({
        'Coil or control voltage': '110 V',
        'Coil or control voltage type': 'AC',
        'Contacts, normally open (NO)': '1',
        'Contacts, normally closed (NC)': '1',
      });
      expect(values['Rated voltage'] ?? null).toBeNull();
      // The one voltage in a contactor's name is its coil, unless a mains one.
      expect(read(...CONTACTOR, 'CONTACTOR 4KW 3P 110VAC')['Coil or control voltage']).toBe(
        '110 V',
      );
    });

    it('does not count the main poles as auxiliary contacts', () => {
      const values = read(...CONTACTOR, '4P CONTACTOR 60A AC-1 (2NO 2NC) 220VDC');
      expect(values['Contacts, normally open (NO)']).toBeNull();
    });

    it('reads a breaker', () => {
      expect(
        read(
          'Power Distribution',
          'Miniature circuit breaker MCB',
          'Miniature Circuit Breaker 1P+N C Curve 10A 6kA 240V a.c.',
        ),
      ).toMatchObject({
        'Number of poles': '1 + N',
        'Trip curve': 'C',
        'Rated current': '10 A',
        'Breaking capacity': '6 kA',
        'Rated voltage': '240 V',
      });
    });
  });

  it('lets the description fill a gap in the name, never overrule it', () => {
    const item = ['Switches Plugs Sockets', 'GPO'] as const;
    expect(read(...item, 'Power Point 10A', '<li>250V a.c.</li>')['Rated voltage']).toBe('250 V');
    expect(read(...item, 'Power Point 230V 240V', '250V')['Rated voltage']).toBeNull();
  });

  it('reads sides by their letter, and not a timer or a wattage', () => {
    const rack = ['Data Communications', 'Network cabinet'] as const;
    expect(read(...rack, '42RU 600W 800D Glass Front')).toMatchObject({
      Width: '600 mm',
      Depth: '800 mm',
      'Rack units': '42 RU',
    });
    expect(read(...rack, 'Cabinet 600W x 600W').Width).toBeNull();
    const fan = read('HVAC', 'Ceiling Fan', 'Ceiling Fan 40W', 'Turbo speed, up to 12h timer');
    expect(fan).toMatchObject({ Power: '40 W' });
    expect(fan.Height ?? null).toBeNull();
    expect(read('HVAC', 'Ceiling Fan', 'Fan 110W x 52H x 33D').Power).toBeNull();
  });

  it('reads pack sizes over a thousand, and the screen of a data cable', () => {
    expect(
      read('Hardware', 'Cable tie', 'Cable Tie Nylon 200X4.8mm Black (Pkt 1,000)')['Pack size'],
    ).toBe('1000');
    expect(read(...PATCH_LEAD, 'Patch Lead Cat 6A Sftp 2.0M Green')).toMatchObject({
      'Cable category': 'Cat 6A',
      Screened: 'S/FTP',
      Length: '2 m',
      Colour: 'Green',
    });
  });

  it.each([
    ['Voltage rating (U0/U)', 'Cable', 'Control', 'Cable Control 0.6/1 kV', '0.6/1 kV'],
    ['Voltage rating (U0/U)', 'Cable', 'Control', 'Cable Control 450/750V', '450/750 V'],
    ['Insulation temperature rating', 'Cable', 'Building Wire', 'Cable V90HT', '90 °C'],
    ['Number of pairs or triads', 'Cable', 'Instrumentation', 'Cable 12 Pair 1.5mm', '12'],
    ['Fibre type', 'Cable', 'Fibre Optic', 'Cable Fibre Optic 6F OM4 LSZH', 'OM4'],
    ['Number of fibres', 'Cable', 'Fibre Optic', 'Cable Fibre Optic 6F OM4 LSZH', '6'],
    ['Low smoke zero halogen', 'Cable', 'Fibre Optic', 'Cable Fibre Optic 6F LSZH', 'Yes'],
    ['Nominal size', 'Cable Management', 'Conduit Bends', 'Bend PVC 50mm 45 Degree', '50 mm'],
    ['Angle', 'Cable Management', 'Conduit Bends', 'Bend PVC 50mm 45 Degree', '45°'],
    ['Material', 'Cable Management', 'Conduit Bends', 'Bend PVC 50mm 45 Degree', 'PVC'],
    ['Lamp base', 'Lamps', 'LED lamp Multi LED', 'Lamp LED R7S 9.5W A60', 'R7s'],
    ['Lamp shape', 'Lamps', 'LED lamp Multi LED', 'Lamp LED B22 9.5W A60', 'A60'],
    ['Thread size', 'Hardware', 'Bolt', 'Bolt M10 x 50', 'M10'],
    ['Wire gauge', ...PATCH_LEAD, 'Patch Lead Cat6 28AWG', '28 AWG'],
    ['Number of gangs', 'Switches Plugs Sockets', 'Light Switch', 'Switch 3 Gang', '3'],
    ['Fluorescent rating (AX)', 'Switches Plugs Sockets', 'Light Switch', 'Switch 16Ax', '16 AX'],
    ['Horizontal or vertical', 'Switches Plugs Sockets', 'GPO', 'GPO Vertical', 'Vertical'],
    ['Number of phases', 'Industrial', 'Frequency converter 1 kV', 'Drive Three Phase', '3'],
  ])('reads %s', (attribute, category, type, name, expected) => {
    expect(read(category, type, name)[attribute]).toBe(expected);
  });

  it('reads a 1/2-way switch as both', () => {
    const type = (name: string) =>
      read('Switches Plugs Sockets', 'Light Switch', name)['Switch type'];
    expect(type('Switch Vertical 3G 1/2Way 16Ax')).toBe('1-way or 2-way');
    expect(type('Switch 2 Way 16Ax')).toBe('2-way');
  });
});

/**
 * Real catalogue names with a value each, picked at random per attribute and
 * checked by hand. A change to a reader that breaks one of these has made the
 * catalogue worse: fix the reader, not the sample.
 */
describe('hand-checked samples', () => {
  it.each(samples.map((s) => [s.attribute, s.value, s.name, s.type] as const))(
    '%s is %s in "%s"',
    (attribute, value, name, type) => {
      const [category, subCategory] = type.split(' > ');
      expect(read(category, subCategory, name)[attribute]).toBe(value);
    },
  );

  it.each([
    [
      'Hardware > Nut',
      'Locknut Heavy Duty 75mm Brass Nickel Plated',
      'Material and finish',
      'Nickel plated brass',
    ],
    // "3 in 1" is not a number of lamps.
    [
      'HVAC > Bathroom Fan Heater Light',
      'Bathroom 3IN1 Heat Fan Light White',
      'Number of heat lamps',
      null,
    ],
    // A pack of mixed sizes has no one size.
    ['Cable Management > Couplers', 'Couplings', 'Nominal size', null],
    ['Switches Plugs Sockets > GPO', 'Power Point White', 'Number of gangs', null],
  ])('%s: "%s" gives %s %s', (type, name, attribute, value) => {
    const [category, subCategory] = type.split(' > ');
    expect(read(category, subCategory, name)[attribute]).toBe(value);
  });
});
