import { format } from 'util';

type Level = 'debug' | 'info' | 'warn' | 'error';
let write: (level: Level, text: string) => void = () => undefined;

/** Where the messages of the shared server code go. */
export const setLog = (to: typeof write): void => void (write = to);

const at = (level: Level) => (...parts: unknown[]) => write(level, format(...parts));

/** The build puts this in the place of `console` everywhere. VS Code keeps its own from being changed. */
export const console = { debug: at('debug'), log: at('info'), info: at('info'), warn: at('warn'), error: at('error'), trace: at('debug') };
