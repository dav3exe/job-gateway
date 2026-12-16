import { describe, expect, it } from 'vitest';
import { isDashboardOrigin } from '../../src/config/env.js';
import { hostnameOf } from '../../src/middleware/local-access.js';

describe('hostnameOf', () => {
  it.each([
    ['127.0.0.1:4100', '127.0.0.1'],
    ['localhost:4100', 'localhost'],
    ['LOCALHOST', 'localhost'],
    ['localhost.:4100', 'localhost'],
    ['[::1]:4100', '::1'],
    ['[::1]', '::1'],
    ['evil.example:4100', 'evil.example'],
  ])('reads %s as %s', (host, expected) => {
    expect(hostnameOf(host)).toBe(expected);
  });

  it.each([undefined, '', ':4100', '[::1', '[::1]x', 'a:b:c', 'localhost:port'])('rejects %s', (host) => {
    expect(hostnameOf(host)).toBeNull();
  });
});

describe('isDashboardOrigin', () => {
  it.each(['https://app.example.com', 'https://app.example.com:8443', 'http://127.0.0.1:4200', 'http://localhost:4200'])('accepts %s', (origin) => {
    expect(isDashboardOrigin(origin)).toBe(true);
  });

  it.each([
    'http://app.example.com',
    'https://app.example.com/',
    'https://app.example.com/dashboard',
    'app.example.com',
    'null',
    '*',
    'ftp://127.0.0.1',
  ])('rejects %s', (origin) => {
    expect(isDashboardOrigin(origin)).toBe(false);
  });
});
