export interface TextSegment {
  readonly text: string;
  readonly href?: string;
}

const LINK = /(?:https?:\/\/|www\.|t\.me\/)[^\s<>"']+/gi;
const TRAILING_PUNCTUATION = /[.,!?;:)\]}»"'“”’]+$/;

export function splitLinks(text: string): TextSegment[] {
  const segments: TextSegment[] = [];
  let last = 0;
  for (const match of text.matchAll(LINK)) {
    const start = match.index ?? 0;
    const link = match[0].replace(TRAILING_PUNCTUATION, "");
    if (link.length === 0) continue;
    if (start > last) segments.push({ text: text.slice(last, start) });
    segments.push({ text: link, href: /^https?:\/\//i.test(link) ? link : `https://${link}` });
    last = start + link.length;
  }
  if (last < text.length) segments.push({ text: text.slice(last) });
  return segments;
}
