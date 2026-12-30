/** Keeps a text in a message as it was written. The space that this adds is invisible. */
export const plainText = (text: string): string => text.replace(/\](?=\()/g, ']\u200B');
