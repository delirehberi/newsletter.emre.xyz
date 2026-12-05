import { describe, it, expect } from 'vitest';
import { isOriginAllowed, normalizeOrigin, parseAllowedOrigins } from '../src/security/origin';

describe('Origin Authorization and CORS Security Suite', () => {
  it('normalizes origins correctly', () => {
    expect(normalizeOrigin('https://myblog.com/path/page')).toBe('https://myblog.com');
    expect(normalizeOrigin('http://localhost:3000/')).toBe('http://localhost:3000');
    expect(normalizeOrigin('myblog.com')).toBe('https://myblog.com');
    expect(normalizeOrigin('')).toBeNull();
  });

  it('parses allowed origins from arrays and JSON strings', () => {
    expect(parseAllowedOrigins(['https://site1.com', 'https://site2.com'])).toEqual([
      'https://site1.com',
      'https://site2.com',
    ]);
    expect(parseAllowedOrigins('["https://a.com", "https://b.com"]')).toEqual([
      'https://a.com',
      'https://b.com',
    ]);
    expect(parseAllowedOrigins('https://a.com, https://b.com')).toEqual([
      'https://a.com',
      'https://b.com',
    ]);
  });

  it('allows all origins when wildcard or empty list is configured', () => {
    expect(isOriginAllowed('https://any-site.com', [])).toBe(true);
    expect(isOriginAllowed('https://any-site.com', null)).toBe(true);
    expect(isOriginAllowed('https://any-site.com', ['*'])).toBe(true);
    expect(isOriginAllowed('https://any-site.com', '["*"]')).toBe(true);
  });

  it('allows authorized domains and blocks unauthorized domains', () => {
    const allowed = ['https://myblog.com', 'http://localhost:5173'];

    expect(isOriginAllowed('https://myblog.com', allowed)).toBe(true);
    expect(isOriginAllowed('http://localhost:5173', allowed)).toBe(true);
    expect(isOriginAllowed('https://attacker.com', allowed)).toBe(false);
    expect(isOriginAllowed('https://other.myblog.com', allowed)).toBe(false);
    expect(isOriginAllowed(null, allowed)).toBe(false);
  });

  it('supports wildcard subdomains', () => {
    const allowed = ['https://*.mycompany.com'];

    expect(isOriginAllowed('https://blog.mycompany.com', allowed)).toBe(true);
    expect(isOriginAllowed('https://news.mycompany.com', allowed)).toBe(true);
    expect(isOriginAllowed('https://other.com', allowed)).toBe(false);
  });
});
