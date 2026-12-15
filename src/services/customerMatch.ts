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

type MergeableCustomer = {
  id: string;
  nama: string;
  noHp?: string;
  kota?: string;
  alamat?: string;
  catatan?: string;
  kategoriManual?: string;
  tipe?: string;
  resellerIdRef?: string;
};

/**
 * Gabungkan pelanggan yang nomor HP-nya sama ke pelanggan pertama, lengkapi data yang kosong, dan tautkan ulang order-nya.
 * Daftar masukan tidak diubah.
 */
export const mergeCustomersByPhone = <C extends MergeableCustomer, O extends { customerId?: string; customerNama: string }>(
  customers: C[],
  orders: O[],
): { customers: C[]; orders: O[]; mergedCount: number } => {
  const masterByPhone = new Map<string, C>();
  const masterIdOf = new Map<string, string>();
  const result: C[] = [];
  for (const cust of customers) {
    const phone = normalizePhone(cust.noHp);
    const master = phone.length >= MIN_PHONE_DIGITS ? masterByPhone.get(phone) : undefined;
    if (!master) {
      const copy = { ...cust };
      if (phone.length >= MIN_PHONE_DIGITS) masterByPhone.set(phone, copy);
      result.push(copy);
      continue;
    }
    masterIdOf.set(cust.id, master.id);
    if ((!master.kota || master.kota === 'Jakarta') && cust.kota) master.kota = cust.kota;
    if (!master.alamat && cust.alamat) master.alamat = cust.alamat;
    if (!master.catatan && cust.catatan) master.catatan = cust.catatan;
    if (cust.kategoriManual && !master.kategoriManual) {
      master.kategoriManual = cust.kategoriManual;
      master.tipe = cust.tipe;
    }
    if (cust.resellerIdRef && !master.resellerIdRef) master.resellerIdRef = cust.resellerIdRef;
  }
  const byId = new Map(result.map((c) => [c.id, c]));
  const relinked = orders.map((order) => {
    const masterId = order.customerId ? masterIdOf.get(order.customerId) : undefined;
    if (!masterId) return order;
    return { ...order, customerId: masterId, customerNama: byId.get(masterId)?.nama || order.customerNama };
  });
  return { customers: result, orders: relinked, mergedCount: masterIdOf.size };
};
