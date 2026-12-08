/**
 * A small, tolerant XML reader for XMP packets. It is not a validating parser: it never throws, closes
 * unbalanced elements as best it can, and resolves namespace prefixes from xmlns declarations in scope.
 * Pure string work so it runs in Node (Vitest) and the browser alike.
 */

export interface XmlElement {
  /** Namespace URI the element's prefix is bound to ('' when unbound). */
  readonly uri: string;
  readonly local: string;
  /** Attributes keyed by `${uri}|${local}`, values entity-decoded. */
  readonly attrs: ReadonlyMap<string, string>;
  readonly children: readonly XmlNode[];
}

export type XmlNode = XmlElement | string;

export const XML_NS = 'http://www.w3.org/XML/1998/namespace';

const TOKEN_RE =
  /<!--[\s\S]*?(?:-->|$)|<\?[\s\S]*?(?:\?>|$)|<!\[CDATA\[([\s\S]*?)(?:\]\]>|$)|<![^>]*>?|<(\/?)([A-Za-z_][\w.:-]*)((?:\s+[^\s=/>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|[^<]+|</g;
const ATTR_RE = /([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

const NAMED_ENTITIES: Readonly<Record<string, string>> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

/** Decode the five XML entities and numeric character references; unknown entities are left as written. */
export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[A-Za-z]+);/g, (whole, body: string) => {
    if (body.startsWith('#')) {
      const code = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      return Number.isFinite(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    }
    return NAMED_ENTITIES[body] ?? whole;
  });
}

/** Escape text for element content or a double- or single-quoted attribute value. */
export function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

interface RawAttr {
  readonly name: string;
  readonly value: string;
}

interface OpenFrame {
  readonly name: string;
  readonly uri: string;
  readonly local: string;
  readonly attrs: ReadonlyMap<string, string>;
  readonly scope: ReadonlyMap<string, string>;
  readonly children: XmlNode[];
}

function readAttrs(source: string): readonly RawAttr[] {
  return Array.from(source.matchAll(ATTR_RE), (m) => ({ name: m[1], value: decodeEntities(m[2] ?? m[3] ?? '') }));
}

function splitName(name: string): { readonly prefix: string; readonly local: string } {
  const colon = name.indexOf(':');
  return colon < 0 ? { prefix: '', local: name } : { prefix: name.slice(0, colon), local: name.slice(colon + 1) };
}

function extendScope(parent: ReadonlyMap<string, string>, attrs: readonly RawAttr[]): ReadonlyMap<string, string> {
  const declared = attrs.filter((a) => a.name === 'xmlns' || a.name.startsWith('xmlns:'));
  if (declared.length === 0) return parent;
  return new Map([...parent, ...declared.map((a): [string, string] => [a.name === 'xmlns' ? '' : a.name.slice(6), a.value])]);
}

function resolveAttrs(attrs: readonly RawAttr[], scope: ReadonlyMap<string, string>): ReadonlyMap<string, string> {
  const entries = attrs
    .filter((a) => a.name !== 'xmlns' && !a.name.startsWith('xmlns:'))
    .map((a): [string, string] => {
      const { prefix, local } = splitName(a.name);
      // Unprefixed attributes are in no namespace (XML Namespaces §6.2).
      const uri = prefix === 'xml' ? XML_NS : prefix ? scope.get(prefix) ?? '' : '';
      return [`${uri}|${local}`, a.value];
    });
  return new Map(entries);
}

function openFrame(name: string, attrSource: string, parentScope: ReadonlyMap<string, string>): OpenFrame {
  const raw = readAttrs(attrSource);
  const scope = extendScope(parentScope, raw);
  const { prefix, local } = splitName(name);
  return { name, uri: scope.get(prefix) ?? '', local, attrs: resolveAttrs(raw, scope), scope, children: [] };
}

function toElement(frame: OpenFrame): XmlElement {
  return { uri: frame.uri, local: frame.local, attrs: frame.attrs, children: frame.children };
}

/**
 * Parse XML into a forest of top-level nodes. Never throws: a close tag with no matching open tag is ignored,
 * a close tag for an outer element closes any inner ones left open, and elements still open at the end are kept.
 */
export function parseXmlLite(xml: string): readonly XmlNode[] {
  const root: XmlNode[] = [];
  const stack: OpenFrame[] = [];
  const top = (): XmlNode[] => (stack.length ? stack[stack.length - 1].children : root);
  const closeTop = (): void => {
    const frame = stack.pop();
    if (frame) top().push(toElement(frame));
  };
  for (const m of xml.matchAll(TOKEN_RE)) {
    const token = m[0];
    if (m[1] !== undefined) top().push(m[1]);
    else if (m[3] !== undefined && m[2] === '/') {
      const at = stack.map((f) => f.name).lastIndexOf(m[3]);
      while (at >= 0 && stack.length > at) closeTop();
    } else if (m[3] !== undefined) {
      const parentScope = stack.length ? stack[stack.length - 1].scope : new Map<string, string>();
      stack.push(openFrame(m[3], m[4] ?? '', parentScope));
      if (m[5] === '/') closeTop();
    } else if (!token.startsWith('<')) top().push(decodeEntities(token));
  }
  while (stack.length) closeTop();
  return root;
}

export function isElement(node: XmlNode): node is XmlElement {
  return typeof node !== 'string';
}

/** Concatenated text of a node and all its descendants. */
export function textOf(node: XmlNode): string {
  return isElement(node) ? node.children.map(textOf).join('') : node;
}

/** Every element in the forest, depth first, parents before children. */
export function allElements(nodes: readonly XmlNode[]): readonly XmlElement[] {
  return nodes.filter(isElement).flatMap((el) => [el, ...allElements(el.children)]);
}
