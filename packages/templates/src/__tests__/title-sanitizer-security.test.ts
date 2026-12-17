import { describe, expect, it } from 'vitest';
import { sanitizeEmailDocument } from '../compiler/document-sanitizer';
import { sanitizeHtmlContent } from '../compiler/sanitizer';

describe('Sanitizer: title RCDATA', () => {
  for (const sanitize of [sanitizeEmailDocument, sanitizeHtmlContent]) {
    it('neutralizes a title closer hidden inside an apparent attribute', () => {
      const payload = '<title><a title="</title><img src=x onerror=alert(1)>">';
      expect(sanitize(payload)).toBe('<img src="x">">');
      expect(sanitize(`<head>${payload}</head>`)).toBe(
        '<head><title>&lt;a title="</title><img src="x">"></head>',
      );
    });

    it('escapes title markup while preserving entities and repeated sanitization', () => {
      const clean = sanitize('<head><title>A &amp; B <b>news</b> &lt;3</title></head>');
      expect(clean).toBe('<head><title>A &amp; B &lt;b&gt;news&lt;/b&gt; &lt;3</title></head>');
      expect(sanitize(clean)).toBe(clean);
    });

    it.each([
      '<title>hidden<img onerror=alert(1)></title>',
      '<body><title>hidden<img onerror=alert(1)></title></body>',
      '<head></head><title>hidden<img onerror=alert(1)></title>',
      '<head><body><title>hidden<img onerror=alert(1)></title></body>',
    ])('drops titles and their raw contents outside the head: %s', (payload) => {
      expect(sanitize(payload)).not.toContain('title');
      expect(sanitize(payload)).not.toContain('hidden');
      expect(sanitize(payload)).not.toContain('<img');
    });

    it.each(['</TiTlE >', '</title/>', '</title data-end="yes">'])(
      'recognizes browser title closing delimiters: %s',
      (closer) => {
        expect(sanitize(`<head><TiTlE>text${closer}</head><img src=x onerror=alert(1)>`)).toBe(
          '<head><title>text</title></head><img src="x">',
        );
      },
    );

    it.each(['<title>', '<title/>'])(
      'consumes unterminated and self-closing title content as RCDATA: %s',
      (opener) => {
        expect(sanitize(`<head>${opener}<img src=x onerror=alert(1)>`)).toBe(
          '<head><title>&lt;img src=x onerror=alert(1)&gt;</title>',
        );
      },
    );

    it('keeps title-like closing names as text', () => {
      expect(sanitize('<head><title>one</titlex><img src=x></title></head>')).toBe(
        '<head><title>one&lt;/titlex&gt;&lt;img src=x&gt;</title></head>',
      );
    });
  }
});
