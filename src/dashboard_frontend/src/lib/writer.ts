/** Who writes here. With accounts, what one person has not sent yet must not be sent by the next one in the same browser. */
let writer = '';
export const setWriter = (id: string) => void (writer = id);
export const ofWriter = (key: string) => (writer ? `${writer}:${key}` : key);
