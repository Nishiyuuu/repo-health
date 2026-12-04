export type LogLevel = 'info' | 'warn' | 'error';

export type Logger = (level: LogLevel, msg: string, fields?: Record<string, unknown>) => void;

const SECRET_KEYS = /token|secret|password|authorization|cookie/i;

export function redact(fields: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(fields).map(([key, value]) => [
      key,
      SECRET_KEYS.test(key) ? '[redacted]' : value,
    ]),
  );
}

export function createLogger(write: (line: string) => void = (line) => console.log(line)): Logger {
  return (level, msg, fields = {}) => {
    write(JSON.stringify({ time: new Date().toISOString(), level, msg, ...redact(fields) }));
  };
}

export const silentLogger: Logger = () => {};
