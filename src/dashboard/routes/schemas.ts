/** The body of every request that saves a document. */
export const contentBody = {
  type: 'object',
  required: ['content'],
  properties: { content: { type: 'string' }, lastModified: { type: 'string' }, version: { type: 'string' } }
};
