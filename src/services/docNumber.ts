/**
 * Nomor dokumen berikutnya untuk awalan tertentu: nomor urut terbesar yang sudah dipakai + 1.
 * Berbeda dengan "jumlah data + 1", nomor yang pernah dihapus tidak dipakai ulang, jadi tidak ada nomor kembar.
 */
export const nextDocNumber = (existing: (string | undefined)[], prefix: string, pad: number): string => {
  let highest = 0;
  for (const number of existing) {
    if (!number || !number.startsWith(prefix)) continue;
    const tail = number.slice(prefix.length);
    if (!/^\d+$/.test(tail)) continue;
    highest = Math.max(highest, Number(tail));
  }
  return `${prefix}${String(highest + 1).padStart(pad, '0')}`;
};
