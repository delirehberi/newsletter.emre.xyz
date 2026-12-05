/**
 * Edge-Native CSS Inliner Engine
 *
 * Inlines CSS rules directly into HTML elements' `style="..."` attributes
 * for universal email client compatibility (Gmail, Outlook, Apple Mail, Yahoo),
 * while keeping `@media` queries in the `<head>` for mobile responsiveness and dark mode.
 *
 * Runs seamlessly in Cloudflare Workers, Node.js, and browser environments
 * with zero native dependencies.
 */

interface ParsedRule {
  selector: string;
  declarations: string;
  isTag: boolean;
  isClass: boolean;
  isId: boolean;
  tag?: string;
  className?: string;
  idName?: string;
}

interface ParsedCss {
  rules: ParsedRule[];
  mediaQueries: string[];
}

/**
 * Parses CSS text into inlineable rules and preserved media queries.
 */
export function parseCss(css: string): ParsedCss {
  const mediaQueries: string[] = [];
  const rules: ParsedRule[] = [];

  // 1. Extract and preserve @media queries
  let cssWithoutMedia = css.replace(
    /@media[^{]+\{(?:[^{}]+|\{[^{}]*\})*\}/gi,
    (match) => {
      mediaQueries.push(match.trim());
      return '';
    }
  );

  // 2. Remove comments
  cssWithoutMedia = cssWithoutMedia.replace(/\/\*[\s\S]*?\*\//g, '');

  // 3. Extract rule blocks
  const ruleRegex = /([^{]+)\{([^}]+)\}/g;
  let match: RegExpExecArray | null;

  while ((match = ruleRegex.exec(cssWithoutMedia)) !== null) {
    const rawSelectors = match[1]?.trim();
    const rawDeclarations = match[2];
    if (!rawSelectors || !rawDeclarations) continue;

    const declarations = splitDeclarations(rawDeclarations).join('; ');

    if (!declarations) continue;

    // Split comma-separated selectors (e.g., "h1, h2, .title")
    const selectors = rawSelectors.split(',').map((s) => s.trim()).filter(Boolean);

    for (const sel of selectors) {
      // Analyze selector type
      if (sel.startsWith('.')) {
        rules.push({
          selector: sel,
          declarations,
          isTag: false,
          isClass: true,
          isId: false,
          className: sel.slice(1),
        });
      } else if (sel.startsWith('#')) {
        rules.push({
          selector: sel,
          declarations,
          isTag: false,
          isClass: false,
          isId: true,
          idName: sel.slice(1),
        });
      } else if (/^[a-zA-Z0-9]+$/.test(sel)) {
        rules.push({
          selector: sel,
          declarations,
          isTag: true,
          isClass: false,
          isId: false,
          tag: sel.toLowerCase(),
        });
      } else if (/^([a-zA-Z0-9]+)\.([a-zA-Z0-9_-]+)$/.test(sel)) {
        // Tag + Class (e.g. table.container, a.button)
        const parts = sel.split('.');
        if (parts[0] && parts[1]) {
          rules.push({
            selector: sel,
            declarations,
            isTag: true,
            isClass: true,
            isId: false,
            tag: parts[0].toLowerCase(),
            className: parts[1],
          });
        }
      } else {
        // General selector fallback
        rules.push({
          selector: sel,
          declarations,
          isTag: false,
          isClass: false,
          isId: false,
        });
      }
    }
  }

  return { rules, mediaQueries };
}

/**
 * Splits a CSS declaration block on `;`, ignoring semicolons inside quoted
 * strings or parentheses (e.g. `url(data:image/png;base64,...)`).
 */
export function splitDeclarations(block: string): string[] {
  const declarations: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  let parenDepth = 0;

  for (const char of block) {
    if (quote) {
      if (char === quote) quote = null;
    } else if (char === '"' || char === "'") {
      quote = char;
    } else if (char === '(') {
      parenDepth += 1;
    } else if (char === ')' && parenDepth > 0) {
      parenDepth -= 1;
    } else if (char === ';' && parenDepth === 0) {
      declarations.push(current);
      current = '';
      continue;
    }
    current += char;
  }
  declarations.push(current);

  return declarations.map((d) => d.trim()).filter(Boolean);
}

/**
 * Escapes a value for use inside a double-quoted HTML attribute.
 */
export function escapeAttribute(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
}

/**
 * Reverses `escapeAttribute` (plus the common `&#39;` form) so an existing
 * attribute value can be merged without being escaped twice.
 */
function unescapeAttribute(value: string): string {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');
}

interface AttributeMatch {
  /** The full `name="value"` text as it appears in the tag. */
  raw: string;
  /** The decoded attribute value. */
  value: string;
}

/**
 * Finds an attribute in a tag's attribute string. The value ends at its own
 * closing quote, so a double-quoted value may contain single quotes (and the
 * reverse), as in `style="font-family: 'Segoe UI'"`.
 */
function readAttribute(attrs: string, name: string): AttributeMatch | null {
  const pattern = new RegExp(`(?:^|\\s)(${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'))`, 'i');
  const match = attrs.match(pattern);
  if (!match || match[1] === undefined) return null;
  return { raw: match[1], value: unescapeAttribute(match[2] ?? match[3] ?? '') };
}

/**
 * Merges two CSS declaration strings.
 * Overwrites properties in `existingStyle` if duplicated in `newStyle`, or appends them.
 */
export function mergeStyles(
  baseStyle: string | undefined,
  overrideStyle: string | undefined
): string {
  const stylesMap = new Map<string, string>();

  function addDecls(str?: string) {
    if (!str) return;
    const decls = splitDeclarations(str);
    for (const decl of decls) {
      const colonIdx = decl.indexOf(':');
      if (colonIdx > 0) {
        const prop = decl.slice(0, colonIdx).trim().toLowerCase();
        const val = decl.slice(colonIdx + 1).trim();
        if (prop && val) {
          stylesMap.set(prop, val);
        }
      }
    }
  }

  addDecls(baseStyle);
  addDecls(overrideStyle);

  const merged = Array.from(stylesMap.entries())
    .map(([prop, val]) => `${prop}: ${val}`)
    .join('; ');

  return merged ? `${merged};` : '';
}

/**
 * Inlines CSS rules into an HTML document string.
 */
export function inlineCss(html: string, css: string): string {
  const { rules, mediaQueries } = parseCss(css);
  let processedHtml = html;

  // Process rules against HTML tags
  for (const rule of rules) {
    // Regex matching HTML open tags; quoted attribute values may contain `>`
    processedHtml = processedHtml.replace(
      /<([a-zA-Z0-9]+)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>/gi,
      (fullMatch, tagName, attrs, selfClosing) => {
        const lowerTag = tagName.toLowerCase();

        // Check if element matches the rule
        let matches = false;

        // Class matching
        const classMatch = readAttribute(attrs, 'class');
        const elementClasses = classMatch
          ? classMatch.value.split(/\s+/).filter(Boolean)
          : [];

        // ID matching
        const idMatch = readAttribute(attrs, 'id');
        const elementId = idMatch ? idMatch.value : '';

        if (rule.isClass && rule.isTag && rule.tag && rule.className) {
          matches = lowerTag === rule.tag && elementClasses.includes(rule.className);
        } else if (rule.isClass && rule.className) {
          matches = elementClasses.includes(rule.className);
        } else if (rule.isId && rule.idName) {
          matches = elementId === rule.idName;
        } else if (rule.isTag && rule.tag) {
          matches = lowerTag === rule.tag;
        }

        if (!matches) {
          return fullMatch;
        }

        // Apply style to element
        const styleMatch = readAttribute(attrs, 'style');
        let newAttrs = attrs;

        if (styleMatch) {
          const merged = mergeStyles(rule.declarations, styleMatch.value);
          newAttrs = newAttrs.replace(
            styleMatch.raw,
            () => `style="${escapeAttribute(merged)}"`
          );
        } else {
          const merged = mergeStyles('', rule.declarations);
          newAttrs = `${newAttrs} style="${escapeAttribute(merged)}"`;
        }

        return `<${tagName}${newAttrs}${selfClosing ? ' /' : ''}>`;
      }
    );
  }

  // Inject preserved media queries into <head>
  if (mediaQueries.length > 0) {
    const mediaStyleBlock = `\n<style type="text/css">\n${mediaQueries.join('\n\n')}\n</style>\n`;
    if (processedHtml.includes('</head>')) {
      processedHtml = processedHtml.replace('</head>', `${mediaStyleBlock}</head>`);
    } else {
      processedHtml = `${mediaStyleBlock}${processedHtml}`;
    }
  }

  return processedHtml;
}
