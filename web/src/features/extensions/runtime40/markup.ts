// Portable SDK 4.0 HUD grammar. Only text, structural elements and local style tokens.
// Build nodes directly, never pass source or text to an HTML parser.
export type MarkupNode = {
  tag: string; id?: string; classes?: string[]; text?: string; children?: MarkupNode[];
};
const validName = /^[A-Za-z][A-Za-z0-9_-]{0,31}$/;
const tags = new Set(['div', 'span', 'strong', 'small', 'p', 'h1', 'h2', 'h3', 'em', 'button']);
const named: Record<string, readonly string[]> = {
  display: ['block', 'inline', 'inline-block', 'flex', 'inline-flex'],
  'flex-direction': ['row', 'column'],
  'flex-wrap': ['wrap', 'nowrap'],
  'align-items': ['center', 'stretch', 'flex-start', 'flex-end', 'baseline'],
  'justify-content': ['center', 'space-between', 'space-around', 'space-evenly', 'flex-start', 'flex-end'],
  'font-weight': ['normal', 'bold', '400', '500', '600', '700', '800', '900'],
  'text-align': ['left', 'center', 'right', 'start', 'end'],
  'border-style': ['solid', 'dashed', 'none'],
};
function styleValue(key: string, value: string): boolean {
  if (Object.prototype.hasOwnProperty.call(named, key)) return named[key].includes(value);
  if (['background', 'background-color', 'color', 'border-color'].includes(key)) {
    return /^(?:transparent|currentColor|#(?:[a-fA-F0-9]{3}|[a-fA-F0-9]{6}|[a-fA-F0-9]{8})|var\(--(?:accent|surface|text|muted|accent-text)\))$/.test(value);
  }
  if (key === 'padding' || key === 'margin') {
    return /^(?:0|(?:[0-9]|[1-3][0-9]|4[0-8])px)(?: (?:0|(?:[0-9]|[1-3][0-9]|4[0-8])px)){0,3}$/.test(value);
  }
  if (key === 'font-size') return /^(?:1[2-9]|[2-3][0-9]|4[0-8])px$/.test(value);
  if (key === 'border-width') return /^(?:0|[0-4]px)$/.test(value);
  if (key === 'gap' || key === 'border-radius') return /^(?:0|(?:[0-9]|[1-5][0-9]|6[0-4])px)$/.test(value);
  return false;
}
function styles(css: string, selectors: Set<string>, dynamic: boolean) {
  const rules: string[] = [];
  if (!css.trim()) return '';
  const blocks = css.trim().split('}');
  if (blocks.pop() !== '') throw new RangeError('css');
  for (const raw of blocks) {
    const match = /^\s*([.#][A-Za-z][A-Za-z0-9_-]{0,31})\s*\{([^{}]{1,1024})$/.exec(raw);
    if (!match || (!dynamic && !selectors.has(match[1])) || rules.length >= 64) throw new RangeError('css');
    const declarations: string[] = [];
    for (const part of match[2].split(';')) {
      if (!part.trim()) continue;
      const [key, value, extra] = part.split(':').map(item => item.trim());
      if (!key || !value || extra !== undefined || !styleValue(key, value) || declarations.length >= 24) {
        throw new RangeError('css');
      }
      declarations.push(key + ':' + value);
    }
    rules.push(match[1] + '{' + declarations.join(';') + '}');
  }
  return rules.join('\n');
}

export function parseMarkup(html: string, css: string, dynamic = false): { nodes: MarkupNode[]; css: string } {
  if (html.length > 16384 || css.length > 16384 || /[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test((html + css).replace(/[\r\n\t]/g, ''))) {
    throw new RangeError('html');
  }
  const root: MarkupNode = { tag: '', children: [] };
  const stack = [root];
  const selectors = new Set<string>();
  let total = 0;
  let index = 0;
  while (index < html.length) {
    const parent = stack[stack.length - 1];
    if (html[index] !== '<') {
      const end = html.indexOf('<', index);
      const text = html.slice(index, end === -1 ? html.length : end);
      index += text.length;
      if (!text.trim()) continue;
      if (parent === root || parent.children || text.length > 512) throw new RangeError('html');
      parent.text = text;
      continue;
    }
    const end = html.indexOf('>', index);
    if (end < 0 || end - index > 256) throw new RangeError('html');
    const content = html.slice(index + 1, end);
    index = end + 1;
    if (content.startsWith('/')) {
      if (parent === root || content.slice(1) !== parent.tag) throw new RangeError('html');
      stack.pop();
      continue;
    }
    const tag = /^[a-z][a-z0-9]*/.exec(content)?.[0];
    if (!tag || !tags.has(tag) || stack.length > 8 || ++total > 96 ||
        parent.text || parent.tag === 'button') throw new RangeError('html');
    const node: MarkupNode = { tag };
    let attributes = content.slice(tag.length);
    while (attributes.length) {
      const attr = /^\s+(id|class)="([^"]+)"/.exec(attributes);
      if (!attr) throw new RangeError('html');
      attributes = attributes.slice(attr[0].length);
      if (attr[1] === 'id') {
        if (node.id || !validName.test(attr[2]) || selectors.has('#' + attr[2])) throw new RangeError('html');
        node.id = attr[2];
        selectors.add('#' + node.id);
      } else {
        const classes = attr[2].split(' ');
        if (node.classes || classes.length > 4 || classes.some(name => !validName.test(name))) throw new RangeError('html');
        node.classes = classes;
        for (const name of classes) selectors.add('.' + name);
      }
    }
    if (tag === 'button' && !node.id) throw new RangeError('html');
    (parent.children ??= []).push(node);
    stack.push(node);
  }
  if (stack.length !== 1) throw new RangeError('html');
  return { nodes: root.children ?? [], css: styles(css, selectors, dynamic) };
}
