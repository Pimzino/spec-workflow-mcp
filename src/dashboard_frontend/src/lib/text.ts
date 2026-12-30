/** `order-tracking-events` becomes `Order tracking events`. */
export function sentenceCase(slug: string): string {
  const words = slug.replace(/[-_]+/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}
