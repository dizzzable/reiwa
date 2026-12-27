/**
 * The operator's server name with its leading flag emoji taken off.
 *
 * The name is shown beside {@link CountryFlag}, which already draws that flag
 * properly. Left in, the emoji is drawn twice on a phone and — on Windows,
 * where it has no glyph — appears as two stray letters in front of the name:
 * "cz Czech". Only a leading or trailing flag is removed, and only the emoji
 * itself; everything the operator typed as words is untouched.
 */
const EDGE_FLAG = /^\s*[\u{1F1E6}-\u{1F1FF}]{2}\s*|\s*[\u{1F1E6}-\u{1F1FF}]{2}\s*$/gu;

export function nameWithoutFlag(name: string): string {
  const stripped = name.replace(EDGE_FLAG, '').trim();
  // A name that is NOTHING but a flag keeps it: an empty row is worse than a
  // duplicated one, and this is what an operator who names hosts `🇩🇪` gets.
  return stripped.length > 0 ? stripped : name.trim();
}
