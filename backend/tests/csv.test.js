// CSV helper for the shipment export (IMPLEMENTATION.md E-05).
const { toCsvCell, toCsvRow } = require('../src/utils/csv');

describe('toCsvCell', () => {
  it('leaves plain text and numbers as they are', () => {
    expect(toCsvCell('Delhi')).toBe('Delhi');
    expect(toCsvCell(12.5)).toBe('12.5');
  });

  it('writes null and undefined as an empty cell', () => {
    expect(toCsvCell(null)).toBe('');
    expect(toCsvCell(undefined)).toBe('');
  });

  it('quotes cells with a comma, quote or line break and doubles the quotes', () => {
    expect(toCsvCell('Acme, Ltd')).toBe('"Acme, Ltd"');
    expect(toCsvCell('The "Best" Co')).toBe('"The ""Best"" Co"');
    expect(toCsvCell('line one\nline two')).toBe('"line one\nline two"');
  });

  it.each(['=1+1', '+91 98', '-5', '@SUM(A1)', '\tcmd', '\rcmd'])(
    'neutralises the formula-like cell %j with a leading quote',
    (value) => {
      expect(toCsvCell(value)).toMatch(/^"?'/);
    },
  );

  it('neutralises a formula and still quotes it when needed', () => {
    expect(toCsvCell('=HYPERLINK("http://x","y")')).toBe('"\'=HYPERLINK(""http://x"",""y"")"');
  });
});

describe('toCsvRow', () => {
  it('joins cells with commas and ends with CRLF', () => {
    expect(toCsvRow(['a', 'b, c', null])).toBe('a,"b, c",\r\n');
  });
});
