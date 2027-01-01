import { MAX_PASSWORD_LENGTH, ROLES } from '../../core/auth-mode.js';

/** The body of every request that saves a document. */
export const contentBody = {
  type: 'object',
  required: ['content'],
  properties: { content: { type: 'string' }, lastModified: { type: 'string' }, version: { type: 'string' } }
};

export const text = (maxLength: number, minLength = 1) => ({ type: 'string', minLength, maxLength });
export const body = (properties: Record<string, object>, optional: Record<string, object> = {}) => ({ body: { type: 'object', required: Object.keys(properties), properties: { ...properties, ...optional } } });
export const password = text(MAX_PASSWORD_LENGTH);
export const role = { enum: ROLES };
/** That it is really this person. The server says where it is needed. */
export const proof = { password, confirmation: text(100) };
