/**
 * 密码哈希和登录令牌（C2，S10、S11）。
 * 这里的随机数只用于安全用途（盐、令牌），直接用 node:crypto，不走 src/core/rng.ts（那个给游戏逻辑用，允许固定种子）。
 * 数据库只存密码的加盐哈希，和令牌的 sha256 哈希，原文不落库。
 */
import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

const SALT_BYTES = 16;
const KEY_BYTES = 64;
const TOKEN_BYTES = 32;

/** 生成随机盐，用 scrypt 算哈希。返回的两个值都是十六进制字符串。 */
export function hashPassword(password: string): { hash: string; salt: string } {
  const salt = randomBytes(SALT_BYTES);
  const hash = scryptSync(password, salt, KEY_BYTES);
  return { hash: hash.toString('hex'), salt: salt.toString('hex') };
}

/** 用同一个盐重算哈希，再用定长比较（timingSafeEqual）对照。 */
export function verifyPassword(password: string, hash: string, salt: string): boolean {
  const expected = Buffer.from(hash, 'hex');
  const actual = scryptSync(password, Buffer.from(salt, 'hex'), expected.length);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

/** 登录令牌：32 字节随机数，base64url 编码。 */
export function newToken(): string {
  return randomBytes(TOKEN_BYTES).toString('base64url');
}

/** 令牌的哈希（sha256 十六进制）。数据库只存这个值。 */
export function tokenHash(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
