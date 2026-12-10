/**
 * Whether the bio may open with a drop cap. CSS's `::first-letter` takes the first letter together with any
 * punctuation right before or after it. When a space follows that (a one-letter first word: "I said", "I, too",
 * "“I said”"), browsers leave the space out of the page's text, so the bio would copy as "Isaid". Such a bio gets no
 * drop cap. Markdown marks are ignored, since they don't reach the page.
 */
export function canDropCap(markdown: string): boolean {
  const text = markdown.replace(/[*_`[\]#>]/g, '').trimStart();
  // Optional punctuation, one letter or digit, all the punctuation that follows, then anything but a space.
  return /^\p{P}*[\p{L}\p{N}]\p{P}*(?!\p{P})\S/u.test(text);
}
