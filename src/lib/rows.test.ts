import { describe, expect, it } from 'vitest';
import { fmt, num, tableCodec } from './rows';

describe('row text', () => {
  const { parse, format } = tableCodec({ a: '', b: 'x', c: '' });
  it('round-trips rows, including gaps', () => {
    const rows = [
      { a: '1', b: '', c: 'text with spaces' },
      { a: '', b: 'only b', c: '' },
    ];
    expect(parse(format(rows))).toEqual(rows);
  });
  it('fills missing fields and keeps the separator out of values', () => {
    expect(parse('1')).toEqual([{ a: '1', b: 'x', c: '' }]);
    expect(format([{ a: 'a|b', b: '', c: '' }])).toBe('a/b');
  });
});

describe('numbers', () => {
  it('reads both decimal signs and rejects the rest', () => {
    expect([num('1,5'), num(' 2.25 '), num('10')]).toEqual([1.5, 2.25, 10]);
    expect([num(''), num('-1'), num('1.2.3'), num('abc')].every(Number.isNaN)).toBe(true);
    expect(fmt(12345.678)).toBe('12,345.7');
  });
});
