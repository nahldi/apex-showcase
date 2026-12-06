import * as fs from 'node:fs';
import * as path from 'node:path';

export interface DiagnosticWritable {
  destroyed?: boolean;
  writableEnded?: boolean;
  on(event: 'error', listener: (error: Error) => void): unknown;
  write(value: string): unknown;
}

export interface GuardedDiagnosticWriter {
  writeLine(value: string): boolean;
  isUnavailable(): boolean;
}

export interface CrashRecorderOptions {
  logFile: string;
  diagnosticStream?: DiagnosticWritable | null;
  reportAppError?: (kind: string, detail: string) => void;
  now?: () => Date;
  maxBytes?: number;
  trimBytes?: number;
}

export interface CrashRecorder {
  record(kind: string, detail: string): boolean;
  isDiagnosticOutputUnavailable(): boolean;
}

function toError(value: unknown): Error & { code?: string } {
  if (value instanceof Error) return value as Error & { code?: string };
  return new Error(String(value));
}

export function guardDiagnosticStream(
  stream: DiagnosticWritable | null | undefined,
  onFailure?: (error: Error & { code?: string }) => void,
): GuardedDiagnosticWriter {
  let unavailable = !stream || stream.destroyed === true || stream.writableEnded === true;
  let failureReported = false;

  const handleStreamError = (value: unknown): void => {
    unavailable = true;
    if (failureReported) return;
    failureReported = true;
    try {
      onFailure?.(toError(value));
    } catch {
                                                                           
    }
  };

  if (stream) {
    try {
      stream.on('error', handleStreamError);
    } catch (error) {
      handleStreamError(error);
    }
  }

  return {
    writeLine(value: string): boolean {
      if (!stream || unavailable || stream.destroyed === true || stream.writableEnded === true) return false;
      try {
        const line = value.endsWith('\n') ? value : value + '\n';
        stream.write(line);
        return !unavailable;
      } catch (error) {
        handleStreamError(error);
        return false;
      }
    },
    isUnavailable(): boolean {
      return unavailable || !stream || stream.destroyed === true || stream.writableEnded === true;
    },
  };
}

export function createCrashRecorder(options: CrashRecorderOptions): CrashRecorder {
  const now = options.now || (() => new Date());
  const maxBytes = options.maxBytes ?? 256 * 1024;
  const trimBytes = options.trimBytes ?? 128 * 1024;
  const diagnostic = guardDiagnosticStream(options.diagnosticStream);
  let writes = 0;
  let recording = false;

  return {
    record(kind: string, detail: string): boolean {
      if (recording) return false;
      recording = true;
      try {
        const safeKind = String(kind).slice(0, 120).replace(/\s+/g, ' ');
        const safeDetail = String(detail).slice(0, 2000).replace(/\s+/g, ' ');
        const line = `[${now().toISOString()}] ${safeKind}: ${safeDetail}\n`;
        fs.mkdirSync(path.dirname(options.logFile), { recursive: true });
        try {
          if (writes % 20 === 0 && fs.existsSync(options.logFile)) {
            const stat = fs.statSync(options.logFile);
            if (stat.size > maxBytes) {
              const tail = fs.readFileSync(options.logFile, 'utf8').slice(-trimBytes);
              fs.writeFileSync(options.logFile, tail);
            }
          }
        } catch {
                                                                      
        }
        writes += 1;
        fs.appendFileSync(options.logFile, line);
        diagnostic.writeLine('[crash] ' + line.trim());
        try {
          options.reportAppError?.(safeKind, safeDetail);
        } catch {
                                                                                 
        }
        return true;
      } catch {
        return false;
      } finally {
        recording = false;
      }
    },
    isDiagnosticOutputUnavailable(): boolean {
      return diagnostic.isUnavailable();
    },
  };
}
