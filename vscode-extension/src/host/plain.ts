/** VS Code reads Markdown links in messages. An invisible space between the two parts keeps them plain text. */
export const plainText = (text: string): string => text.replace(/\](?=\()/g, ']\u200B');
