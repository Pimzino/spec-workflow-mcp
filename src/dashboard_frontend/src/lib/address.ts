/** Whether this address always means the computer of the person who looks at it. */
export const isLocal = (hostname: string) => hostname === 'localhost' || hostname === '[::1]' || /^127(\.\d+){3}$/.test(hostname);
