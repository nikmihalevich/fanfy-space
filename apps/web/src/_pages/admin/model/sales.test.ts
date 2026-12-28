import { it, expect } from 'vitest';
import { minor, decimal } from './sales';

it('сохраняет точные суммы без округления и конвертации', () => {
  expect(minor('0001,2', 2)).toBe('120');
  expect(minor('0.0001', 4)).toBe('1');
  expect(minor('15', 0)).toBe('15');
  expect(decimal('1', 2)).toBe('0,01');
  const large = '999999999999999999';
  expect(minor(decimal(large, 4), 4)).toBe(large);
  for (const invalid of [
    '0',
    '0.001',
    '-1',
    '1e3',
    '1.2.3',
    large + '0',
    '1,',
  ]) {
    expect(minor(invalid, 2)).toBeNull();
  }
});
