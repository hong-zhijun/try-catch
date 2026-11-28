import { describe, expect, it } from 'vitest';
import { DEFAULT_TITLE, pageTitle } from './useTitleNotice';

describe('pageTitle（S21）', () => {
  it('没有未看的遭遇和未读战报：默认标题', () => {
    expect(pageTitle(0, 0)).toBe(DEFAULT_TITLE);
    expect(pageTitle(0)).toBe(DEFAULT_TITLE);
  });

  it('只有遭遇：(n) 新遭遇；只有战报：(n) 被挑战', () => {
    expect(pageTitle(1)).toBe('(1) 新遭遇');
    expect(pageTitle(2, 0)).toBe('(2) 新遭遇');
    expect(pageTitle(0, 1)).toBe('(1) 被挑战');
  });

  it('两者都有：(n) 新动静，n 是两者之和', () => {
    expect(pageTitle(2, 1)).toBe('(3) 新动静');
  });
});

describe('pageTitle 加上交换请求（C4，4.1）', () => {
  it('只有交换请求：(n) 交换请求', () => {
    expect(pageTitle(0, 0, 1)).toBe('(1) 交换请求');
    expect(pageTitle(0, 0, 2)).toBe('(2) 交换请求');
  });

  it('和别的任何一种同时有：(n) 新动静，n 是各项之和', () => {
    expect(pageTitle(1, 0, 1)).toBe('(2) 新动静');
    expect(pageTitle(0, 1, 2)).toBe('(3) 新动静');
    expect(pageTitle(2, 1, 1)).toBe('(4) 新动静');
  });
});
