/** Samakan format nomor HP: hanya angka, awalan 62 menjadi 0. */
export const normalizePhone = (phone?: string): string => {
  if (!phone) return '';
  let digits = phone.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('62')) {
    digits = '0' + digits.substring(2);
  } else if (!digits.startsWith('0') && digits.length >= 8) {
    digits = '0' + digits;
  }
  return digits;
};

const MIN_PHONE_DIGITS = 8;

/**
 * Pelanggan yang sama dengan pembeli di order: ID yang dipilih, lalu nomor HP yang sama.
 * Nama hanya dipakai bila salah satu pihak tidak punya nomor HP, agar dua orang bernama sama tidak tergabung.
 */
export const findOrderCustomer = <C extends { id: string; nama: string; noHp?: string }>(
  customers: C[],
  order: { customerId?: string; nama: string; hp: string },
): C | undefined => {
  if (order.customerId) {
    const chosen = customers.find((c) => c.id === order.customerId);
    if (chosen) return chosen;
  }
  const phone = normalizePhone(order.hp);
  const hasPhone = phone.length >= MIN_PHONE_DIGITS;
  if (hasPhone) {
    const byPhone = customers.find((c) => normalizePhone(c.noHp) === phone);
    if (byPhone) return byPhone;
  }
  const nama = order.nama.trim().toLowerCase();
  if (!nama) return undefined;
  return customers.find((c) => {
    if (c.nama.trim().toLowerCase() !== nama) return false;
    const otherHasPhone = normalizePhone(c.noHp).length >= MIN_PHONE_DIGITS;
    return !hasPhone || !otherHasPhone;
  });
};
