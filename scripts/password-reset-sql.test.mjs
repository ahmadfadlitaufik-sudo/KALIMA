import { describe, expect, it } from 'vitest';
import { buildResetSql } from './password-reset-sql.mjs';
import { hashPassword } from '../worker/crypto.ts';

const SALT = '00112233445566778899aabbccddeeff';

describe('buildResetSql', () => {
  it('stores a hash the app can verify and ends the user sessions', async () => {
    const sql = await buildResetSql('Owner@Kalima.id', 'Sandi#Baru2026', SALT);

    expect(sql).toContain(`password_hash = '${await hashPassword('Sandi#Baru2026', SALT)}'`);
    expect(sql).toContain(`salt = '${SALT}'`);
    expect(sql).toContain("WHERE email = 'owner@kalima.id'");
    expect(sql).toContain('DELETE FROM sessions');
    expect(sql).not.toContain('Sandi#Baru2026');
  });

  it('refuses an address that is not a plain email', async () => {
    await expect(buildResetSql("x' OR '1'='1", 'Sandi#Baru2026', SALT)).rejects.toThrow('Email tidak valid');
  });

  it('refuses a password the app would refuse', async () => {
    await expect(buildResetSql('owner@kalima.id', '12345678', SALT)).rejects.toThrow('terlalu umum');
  });
});
