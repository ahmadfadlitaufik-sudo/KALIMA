import { describe, expect, it } from 'vitest';
import { findOrderCustomer, mergeCustomersByPhone } from './customerMatch';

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

describe('mergeCustomersByPhone', () => {
  const customers = [
    { id: 'c1', nama: 'Andi', noHp: '0812-3456-789', kota: '', alamat: '' },
    { id: 'c2', nama: 'Andi S', noHp: '+62 812 3456 789', kota: 'Makassar', alamat: 'Jl. A' },
    { id: 'c3', nama: 'Budi', noHp: '' },
  ];
  const orders = [
    { id: 'o1', customerId: 'c2', customerNama: 'Andi S' },
    { id: 'o2', customerId: 'c3', customerNama: 'Budi' },
  ];

  it('folds same-phone customers into the first one and relinks their orders', () => {
    const result = mergeCustomersByPhone(customers, orders);
    expect(result.mergedCount).toBe(1);
    expect(result.customers.map((c) => c.id)).toEqual(['c1', 'c3']);
    expect(result.customers[0]).toMatchObject({ kota: 'Makassar', alamat: 'Jl. A' });
    expect(result.orders[0]).toMatchObject({ customerId: 'c1', customerNama: 'Andi' });
    expect(result.orders[1]).toBe(orders[1]);
  });

  it('leaves the input lists untouched', () => {
    mergeCustomersByPhone(customers, orders);
    expect(customers[0].kota).toBe('');
    expect(orders[0].customerId).toBe('c2');
  });
});
