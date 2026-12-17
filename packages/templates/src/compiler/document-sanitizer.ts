/**
 * Email Document Sanitizer
 * Sanitizes user-edited, full email HTML documents (newsletter HTML, custom template layouts)
 * before they are stored, sent, or rendered in the dashboard.
 *
 * The input is tokenized the way an HTML parser reads tags and attributes. Only allowlisted
 * elements are re-emitted, and their attributes are re-serialized, so markup the browser would
 * read differently from this tokenizer cannot slip through. Removed:
 * - script-capable elements together with their content (script, iframe, object, svg, form, ...),
 * - event handler attributes and URL attributes whose scheme is not allowlisted (checked after
 *   decoding HTML entities, so `jav&#x09;ascript:` is caught),
 * - CSS that can execute or load code (expression(), javascript:, behavior, -moz-binding, @import),
 * - comments, except Outlook conditional comments, whose content is sanitized recursively.
 */

import { UNSUBSCRIBE_URL_PLACEHOLDER } from '@nostr-newsletter/core';

/** Elements dropped together with everything inside them. */
const DROP_WITH_CONTENT = new Set([
  'script',
  'iframe',
  'frame',
  'frameset',
  'object',
  'embed',
  'applet',
  'noscript',
  'noembed',
  'noframes',
  'template',
  'svg',
  'math',
  'form',
  'textarea',
  'select',
  'button',
  'xmp',
  'plaintext',
]);

/** Elements re-emitted (with sanitized attributes). Unknown elements are unwrapped: tag dropped, content kept. */
const ALLOWED_TAGS = new Set([
  'html', 'head', 'body', 'meta', 'style',
  'table', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th', 'caption', 'col', 'colgroup',
  'div', 'span', 'p', 'br', 'hr', 'a', 'img', 'picture', 'source',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'strong', 'b', 'em', 'i', 'u', 's', 'strike', 'del', 'ins', 'small', 'big', 'sup', 'sub', 'mark',
  'blockquote', 'pre', 'code', 'kbd', 'samp', 'abbr', 'cite', 'q', 'time', 'address', 'wbr',
  'ul', 'ol', 'li', 'dl', 'dt', 'dd',
  'center', 'font', 'section', 'article', 'header', 'footer', 'main', 'nav', 'aside', 'figure', 'figcaption',
]);

/** Outlook / VML namespaces used inside conditional comments (e.g. `<v:roundrect>`, `<o:p>`). */
const OFFICE_TAG = /^(?:v|o|w):[a-z][a-z0-9-]*$/;

/** Attributes holding a URL; their scheme must be allowlisted. */
const URL_ATTRIBUTES = new Set([
  'href', 'src', 'background', 'poster', 'cite', 'longdesc', 'lowsrc', 'dynsrc',
  'action', 'formaction', 'xlink:href', 'data', 'codebase', 'usemap',
]);

/** Attributes never kept. */
const DENIED_ATTRIBUTES = new Set(['srcdoc', 'formaction', 'action', 'ping', 'is']);

const SAFE_URL_SCHEMES = new Set(['http', 'https', 'mailto', 'tel', 'lightning', 'nostr', 'cid']);

const NAMED_ENTITIES: Record<string, string> = {
  colon: ':', tab: '\t', newline: '\n', lpar: '(', rpar: ')', sol: '/', bsol: '\\', period: '.',
  comma: ',', semi: ';', excl: '!', num: '#', grave: '`', amp: '&', quot: '"', apos: "'", lt: '<', gt: '>',
};

/**
 * Decodes the character references a browser would decode in an attribute value.
 */
function decodeEntities(value: string): string {
  return value
    .replace(/&#(x[0-9a-f]+|\d+);?/gi, (_, code: string) => {
      const point = code[0] === 'x' || code[0] === 'X' ? parseInt(code.slice(1), 16) : parseInt(code, 10);
      return Number.isFinite(point) && point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : '';
    })
    .replace(/&([a-z]+);?/gi, (match, name: string) => NAMED_ENTITIES[name.toLowerCase()] ?? match);
}

/**
 * True when a URL attribute value is safe after entity decoding.
 * Merge tags such as `{{UNSUBSCRIBE_URL}}` are allowed; whatever remains around them must be a
 * relative URL or use an allowlisted scheme.
 */
export function isSafeEmailUrl(rawValue: string): boolean {
  const decoded = decodeEntities(rawValue)
    .replace(/\{\{[^{}]*\}\}/g, '')
    .replace(/[\u0000- \u007f-\u009f]/g, '')
    .toLowerCase();
  if (decoded === '') return true;

  const schemeEnd = decoded.search(/[:/?#]/);
  if (schemeEnd === -1 || decoded[schemeEnd] !== ':') {
    return true; // relative URL or fragment
  }
  return SAFE_URL_SCHEMES.has(decoded.slice(0, schemeEnd));
}

/**
 * True when CSS (a style attribute or style block) contains constructs that execute or load code.
 * CSS comments and escapes are resolved first, so `exp\72ession(` and `java/**\/script:` are caught.
 */
export function isDangerousCss(css: string): boolean {
  const normalized = decodeEntities(css)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\\([0-9a-f]{1,6})\s?/gi, (_, hex: string) => {
      const point = parseInt(hex, 16);
      return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : '';
    })
    .replace(/\\(.)/g, '$1')
    .replace(/[\s\u0000]+/g, '')
    .toLowerCase();

  if (
    normalized.includes('expression(') ||
    normalized.includes('javascript:') ||
    normalized.includes('vbscript:') ||
    normalized.includes('behavior:') ||
    normalized.includes('-moz-binding') ||
    normalized.includes('@import') ||
    normalized.includes('</')
  ) {
    return true;
  }
  // Raster data: images are inert; any other data: URL is rejected.
  return /data:(?!image\/(?:png|gif|jpe?g|webp)[;,])/.test(normalized);
}

interface ParsedAttribute {
  name: string;
  value: string | null;
}

interface ParsedTag {
  name: string;
  attributes: ParsedAttribute[];
  selfClosing: boolean;
  end: number;
}

const isSpace = (ch: string | undefined) => ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\f';

/**
 * Reads a start tag at `start` (which points at '<') following the HTML tokenizer's rules for
 * attribute names and quoted/unquoted values. Returns null when the tag never closes.
 */
function readStartTag(html: string, start: number): ParsedTag | null {
  let i = start + 1;
  let name = '';
  while (i < html.length && !isSpace(html[i]) && html[i] !== '/' && html[i] !== '>') {
    name += html[i];
    i++;
  }

  const attributes: ParsedAttribute[] = [];
  let selfClosing = false;

  while (i < html.length) {
    const ch = html[i];
    if (isSpace(ch)) {
      i++;
      continue;
    }
    if (ch === '>') {
      return { name: name.toLowerCase(), attributes, selfClosing, end: i + 1 };
    }
    if (ch === '/') {
      selfClosing = html[i + 1] === '>';
      i++;
      continue;
    }

    let attrName = html[i]!;
    i++;
    while (i < html.length && !isSpace(html[i]) && html[i] !== '/' && html[i] !== '>' && html[i] !== '=') {
      attrName += html[i];
      i++;
    }
    while (isSpace(html[i])) i++;

    let value: string | null = null;
    if (html[i] === '=') {
      i++;
      while (isSpace(html[i])) i++;
      const quote = html[i];
      if (quote === '"' || quote === "'") {
        const close = html.indexOf(quote, i + 1);
        if (close === -1) return null;
        value = html.slice(i + 1, close);
        i = close + 1;
      } else {
        value = '';
        while (i < html.length && !isSpace(html[i]) && html[i] !== '>') {
          value += html[i];
          i++;
        }
      }
    }
    attributes.push({ name: attrName.toLowerCase(), value });
  }
  return null;
}

function sanitizeAttributes(tagName: string, attributes: ParsedAttribute[]): string {
  let out = '';
  const seen = new Set<string>();
  for (const { name, value } of attributes) {
    if (!/^[a-z_:][a-z0-9_:.-]*$/.test(name) || seen.has(name)) continue;
    if (name.startsWith('on') || DENIED_ATTRIBUTES.has(name)) continue;
    if (tagName === 'style' && name !== 'type' && name !== 'media') continue;

    if (value !== null) {
      if (URL_ATTRIBUTES.has(name) && !isSafeEmailUrl(value)) continue;
      if (name === 'srcset' && !value.split(',').every((candidate) => isSafeEmailUrl(candidate.trim().split(/\s+/)[0] ?? ''))) {
        continue;
      }
      if (name === 'style' && isDangerousCss(value)) continue;
      if (name === 'http-equiv' && /^(refresh|set-cookie)$/i.test(decodeEntities(value).trim())) continue;
    }

    seen.add(name);
    out += value === null ? ` ${name}` : ` ${name}="${value.replace(/"/g, '&quot;')}"`;
  }
  return out;
}

/** Index just past the `</name ...>` that closes a raw or dropped element, or the end of input. */
function skipPastClosingTag(html: string, from: number, name: string): { contentEnd: number; next: number } {
  const closer = new RegExp(`</${name}(?=[\\s/>])`, 'ig');
  closer.lastIndex = from;
  const match = closer.exec(html);
  if (!match) return { contentEnd: html.length, next: html.length };
  const gt = html.indexOf('>', match.index);
  return { contentEnd: match.index, next: gt === -1 ? html.length : gt + 1 };
}

/**
 * Handles a comment body. Only Outlook conditional comments are kept; their content is sanitized.
 */
function sanitizeComment(body: string): string {
  const conditional = body.match(/^\[if ([a-z0-9 ()!|&]+)\]>([\s\S]*)<!\[endif\]$/i);
  if (conditional) {
    return `<!--[if ${conditional[1]}]>${sanitizeFragment(conditional[2]!)}<![endif]-->`;
  }
  const revealedStart = body.match(/^\[if ([a-z0-9 ()!|&]+)\]><!$/i);
  if (revealedStart) {
    return `<!--[if ${revealedStart[1]}]><!-->`;
  }
  if (body === '<![endif]') {
    return '<!--<![endif]-->';
  }
  return '';
}

function sanitizeFragment(html: string): string {
  let out = '';
  let i = 0;
  let inHead = false;

  while (i < html.length) {
    const lt = html.indexOf('<', i);
    if (lt === -1) {
      out += html.slice(i);
      break;
    }
    out += html.slice(i, lt);
    i = lt;

    // Comments end at "-->" or "--!>", as browsers end them.
    if (html.startsWith('<!--', i)) {
      const close = html.slice(i + 4).search(/--!?>/);
      if (close === -1) break; // unterminated comment swallows the rest, as in a browser
      const body = html.slice(i + 4, i + 4 + close);
      out += sanitizeComment(body);
      i = i + 4 + close + (html[i + 4 + close + 2] === '!' ? 4 : 3);
      continue;
    }

    if (html.startsWith('<!', i) || html.startsWith('<?', i)) {
      const gt = html.indexOf('>', i);
      const declaration = html.slice(i, gt === -1 ? html.length : gt + 1);
      if (/^<!doctype\s[^<>]*>$/i.test(declaration)) out += declaration;
      i = gt === -1 ? html.length : gt + 1;
      continue;
    }

    if (html[i + 1] === '/') {
      const closing = html.slice(i).match(/^<\/([a-zA-Z][a-zA-Z0-9:-]*)[^>]*>/);
      if (!closing) {
        out += '&lt;';
        i++;
        continue;
      }
      const name = closing[1]!.toLowerCase();
      if (name === 'head' || name === 'html') inHead = false;
      if (ALLOWED_TAGS.has(name) || OFFICE_TAG.test(name)) out += `</${name}>`;
      i += closing[0].length;
      continue;
    }

    if (!/[a-zA-Z]/.test(html[i + 1] ?? '')) {
      out += '&lt;';
      i++;
      continue;
    }

    const tag = readStartTag(html, i);
    if (!tag) break; // a tag still open at the end of input is dropped, as in a browser
    if (tag.name === 'head') inHead = true;
    if (tag.name === 'body') inHead = false;

    if (DROP_WITH_CONTENT.has(tag.name)) {
      i = tag.selfClosing ? tag.end : skipPastClosingTag(html, tag.end, tag.name).next;
      continue;
    }

    if (tag.name === 'style' || tag.name === 'title') {
      const { contentEnd, next } = skipPastClosingTag(html, tag.end, tag.name);
      const content = html.slice(tag.end, contentEnd);
      if (tag.name === 'title' && inHead) {
        // RCDATA ends at the first title closer, even inside apparent quoted attributes.
        out += `<title>${content.replaceAll('<', '&lt;').replaceAll('>', '&gt;')}</title>`;
      } else if (tag.name === 'style' && !isDangerousCss(content)) {
        out += `<style${sanitizeAttributes('style', tag.attributes)}>${content}</style>`;
      }
      i = next;
      continue;
    }

    if (ALLOWED_TAGS.has(tag.name) || OFFICE_TAG.test(tag.name)) {
      out += `<${tag.name}${sanitizeAttributes(tag.name, tag.attributes)}${tag.selfClosing ? ' /' : ''}>`;
    }
    i = tag.end;
  }

  return out;
}

/**
 * Sanitizes a complete, user-edited email HTML document (or fragment) for storage and rendering.
 */
export function sanitizeEmailDocument(html: string | null | undefined): string {
  if (!html) return '';
  return sanitizeFragment(html);
}

/**
 * Validates a template stylesheet. Returns the CSS unchanged when safe, or null when it contains
 * constructs that execute or load code, or that would close the surrounding <style> element.
 */
export function sanitizeTemplateCss(css: string | null | undefined): string | null {
  if (!css) return '';
  return isDangerousCss(css) ? null : css;
}

/** Placeholders the send pipeline replaces with a signed unsubscribe link. */
export const UNSUBSCRIBE_PLACEHOLDERS = [UNSUBSCRIBE_URL_PLACEHOLDER, '{{unsubscribeUrl}}'] as const;

/**
 * True when the document still links to the unsubscribe placeholder.
 */
export function hasUnsubscribePlaceholder(html: string): boolean {
  return UNSUBSCRIBE_PLACEHOLDERS.some((placeholder) => html.includes(placeholder));
}
