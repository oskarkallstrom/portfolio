/** The first letters of the first and last word of a name, for the header's monogram. Skips placeholder markers. */
export function initials(name: string): string {
  const words = name
    .replace(/\[PLACEHOLDER\]/g, ' ')
    .split(/\s+/)
    .filter((word) => /^\p{L}/u.test(word));
  const first = words[0];
  if (!first) return '';
  const last = words.length > 1 ? words[words.length - 1] : undefined;
  return (first[0] ?? '') + (last?.[0] ?? '');
}
