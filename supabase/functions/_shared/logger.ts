export type LogLevel = 'info' | 'warn' | 'error';

export interface StructuredLog {
  session_id: string;
  gate: string;
  status: 'started' | 'passed' | 'failed' | 'event';
  [key: string]: unknown;
}

export function logGate(level: LogLevel, fields: StructuredLog): void {
  const line = JSON.stringify({ timestamp: new Date().toISOString(), level, ...fields });
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.info(line);
}
