import { hashPassword, isAcceptablePassword } from '../worker/crypto.ts';

const PLAIN_EMAIL = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/;

/**
 * SQL untuk mengganti kata sandi satu akun, mengaktifkannya kembali, dan mengakhiri semua sesinya.
 * Kata sandi hanya masuk sebagai hash PBKDF2 yang sama dengan aplikasi; teks aslinya tidak ikut.
 */
export const buildResetSql = async (rawEmail, password, saltHex) => {
  const email = String(rawEmail).trim().toLowerCase();
  if (!PLAIN_EMAIL.test(email)) {
    throw new Error('Email tidak valid.');
  }
  const reason = isAcceptablePassword(password);
  if (reason) {
    throw new Error(reason);
  }
  const hash = await hashPassword(password, saltHex);
  return [
    `UPDATE users SET password_hash = '${hash}', salt = '${saltHex}', active = 1 WHERE email = '${email}';`,
    `DELETE FROM sessions WHERE user_id = (SELECT id FROM users WHERE email = '${email}');`,
    `DELETE FROM login_failures WHERE email = '${email}';`,
  ].join(' ');
};
