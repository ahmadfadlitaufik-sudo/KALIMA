/**
 * Pulihkan akses bila kata sandi Owner (atau akun lain) lupa: ganti sandi langsung di database,
 * aktifkan kembali akun, dan akhiri semua sesinya. Kata sandi diketik tersembunyi dan tidak pernah dicetak.
 *
 * Pakai:  npm run reset-password            (database live, perlu login wrangler)
 *         npm run reset-password -- --local (database uji lokal)
 */
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { buildResetSql } from './password-reset-sql.mjs';
import { ask } from './terminal-input.mjs';

const target = process.argv.includes('--local') ? '--local' : '--remote';
const email = await ask('Email akun: ');
const password = await ask('Kata sandi baru (tidak tampil saat diketik): ', true);
if ((await ask('Ulangi kata sandi baru: ', true)) !== password) {
  console.error('Kedua kata sandi tidak sama. Tidak ada yang diubah.');
  process.exit(1);
}

let sql;
try {
  sql = await buildResetSql(email, password, randomBytes(16).toString('hex'));
} catch (error) {
  console.error(`${error.message} Tidak ada yang diubah.`);
  process.exit(1);
}

const confirm = await ask(`Ganti kata sandi ${email.trim().toLowerCase()} di database ${target === '--remote' ? 'LIVE' : 'lokal'}? Ketik "ya": `);
if (confirm.toLowerCase() !== 'ya') {
  console.log('Dibatalkan. Tidak ada yang diubah.');
  process.exit(0);
}

const output = execFileSync('npx', ['wrangler', 'd1', 'execute', 'kalima-db', target, '--json', '--command', sql], { encoding: 'utf8' });
const changed = JSON.parse(output)[0]?.meta?.changes ?? 0;
console.log(changed > 0 ? 'Selesai. Masuk dengan kata sandi baru; semua sesi lama sudah diakhiri.' : 'Email tidak ditemukan. Tidak ada yang diubah.');
