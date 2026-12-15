import { describe, expect, it } from 'vitest';
import { findOrderCustomer } from './customerMatch';

const customers = [
  { id: 'c1', nama: 'Andi', noHp: '0812-3456-7890' },
  { id: 'c2', nama: 'Budi', noHp: '' },
  { id: 'c3', nama: 'Sari', noHp: '081299998888' },
];

describe('findOrderCustomer', () => {
  it('uses the chosen customer id first', () => {
    expect(findOrderCustomer(customers, { customerId: 'c3', nama: 'Andi', hp: '' })?.id).toBe('c3');
  });

  it('matches the same phone written differently', () => {
    expect(findOrderCustomer(customers, { nama: 'Andi Baru', hp: '+62 812 3456 7890' })?.id).toBe('c1');
  });

  it('does not merge two people who share a name but have different phones', () => {
    expect(findOrderCustomer(customers, { nama: 'andi', hp: '081311112222' })).toBeUndefined();
  });

  it('falls back to the name when either side has no phone', () => {
    expect(findOrderCustomer(customers, { nama: 'ANDI', hp: '' })?.id).toBe('c1');
    expect(findOrderCustomer(customers, { nama: 'Budi', hp: '081377776666' })?.id).toBe('c2');
  });
});
