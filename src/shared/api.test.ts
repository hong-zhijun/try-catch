import { describe, expect, it } from 'vitest';
import { userNameKey, validatePassword, validateUserName } from './api';

describe('validateUserName（S10）', () => {
  it('1 到 8 个字合法', () => {
    expect(validateUserName('a')).toBeNull();
    expect(validateUserName('测试甲')).toBeNull();
    expect(validateUserName('一二三四五六七八')).toBeNull();
  });

  it('空串、9 个字不合法', () => {
    expect(validateUserName('')).not.toBeNull();
    expect(validateUserName('   ')).not.toBeNull();
    expect(validateUserName('一二三四五六七八九')).not.toBeNull();
    expect(validateUserName('abcdefghi')).not.toBeNull();
  });

  it('按字符计：8 个中文字合法，8 个字母加一个 emoji 的码点数也按一个字算', () => {
    expect(validateUserName('一二三四五六七八')).toBeNull();
    // 码点计数：这个是 8 个码点（一个 emoji 算一个字）
    expect(validateUserName('abcdefg😀')).toBeNull();
    expect(validateUserName('abcdefgh😀')).not.toBeNull();
  });

  it('中间含空白不合法，首尾空白会被去掉', () => {
    expect(validateUserName('a b')).not.toBeNull();
    expect(validateUserName('a\tb')).not.toBeNull();
    expect(validateUserName('  小明  ')).toBeNull();
    // 去掉首尾空白后剩 8 个字，仍然合法
    expect(validateUserName('  一二三四五六七八  ')).toBeNull();
  });

  it('控制字符不合法', () => {
    expect(validateUserName('a\u0000')).not.toBeNull();
    expect(validateUserName('a\u0007b')).not.toBeNull();
  });

  it('返回中文错误文案', () => {
    expect(validateUserName('')).toBe('用户名要 1 到 8 个字');
  });
});

describe('userNameKey', () => {
  it('大小写、首尾空格不同的名字得到同一个键', () => {
    expect(userNameKey('Alice')).toBe(userNameKey('alice'));
    expect(userNameKey(' ALICE ')).toBe(userNameKey('alice'));
    expect(userNameKey('小明')).toBe('小明');
  });

  it('全角和半角字母做 NFKC 规范化后相同', () => {
    expect(userNameKey('ＡＢＣ')).toBe(userNameKey('abc'));
  });
});

describe('validatePassword（S10）', () => {
  it('至少 6 位合法，5 位不合法', () => {
    expect(validatePassword('123456')).toBeNull();
    expect(validatePassword('12345')).toBe('密码至少 6 位');
    expect(validatePassword('')).not.toBeNull();
  });

  it('没有其他要求：允许空格和符号，按字符计数', () => {
    expect(validatePassword('a b c d e f')).toBeNull();
    expect(validatePassword('密码一二三四')).toBeNull();
    expect(validatePassword('密码一二三')).not.toBeNull();
  });
});
