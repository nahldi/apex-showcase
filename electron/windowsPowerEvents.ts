                                                                          
                                                                       
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

export interface WindowsPowerEvent {
  recordId: string;
  timeMs: number;
  timeISO: string;
  bugcheckCode: number;
  powerButtonTimestamp: string;
  longPowerButtonPressDetected: boolean;
  wheaBootErrorCount: number;
  classification: 'hard-reset' | 'bugcheck' | 'power-button';
}

const STATE_FILE = 'windows-power-event-state.json';
const MAX_EVENT_AGE_MS = 7 * 24 * 60 * 60 * 1000;

function xmlValue(xml: string, name: string): string {
  const match = new RegExp("<Data\\s+Name=['\"]" + name + "['\"]>([^<]*)<\\/Data>", 'i').exec(xml);
  return match ? match[1].trim() : '';
}

export function parseKernelPowerEventXml(xmlRaw: string): WindowsPowerEvent | null {
  const xml = String(xmlRaw || '');
  const recordId = (/<EventRecordID>(\d+)<\/EventRecordID>/i.exec(xml) || [])[1] || '';
  const timeISO = (/<TimeCreated\s+SystemTime=['\"]([^'\"]+)['\"]/i.exec(xml) || [])[1] || '';
  const timeMs = Date.parse(timeISO);
  if (!recordId || !Number.isFinite(timeMs)) return null;
  const bugcheckCode = Number(xmlValue(xml, 'BugcheckCode')) || 0;
  const powerButtonTimestamp = xmlValue(xml, 'PowerButtonTimestamp') || '0';
  const longPowerButtonPressDetected = /^true$/i.test(xmlValue(xml, 'LongPowerButtonPressDetected'));
  const wheaBootErrorCount = Number(xmlValue(xml, 'WHEABootErrorCount')) || 0;
  const classification: WindowsPowerEvent['classification'] = bugcheckCode > 0
    ? 'bugcheck'
    : (powerButtonTimestamp !== '0' || longPowerButtonPressDetected)
      ? 'power-button'
      : 'hard-reset';
  return {
    recordId,
    timeMs,
    timeISO: new Date(timeMs).toISOString(),
    bugcheckCode,
    powerButtonTimestamp,
    longPowerButtonPressDetected,
    wheaBootErrorCount,
    classification,
  };
}

function writeSeenState(dir: string, event: WindowsPowerEvent): void {
  try {
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, STATE_FILE);
    const temp = file + '.tmp-' + process.pid;
    fs.writeFileSync(temp, JSON.stringify({ recordId: event.recordId, timeISO: event.timeISO }) + '\n', 'utf8');
    try {
      fs.renameSync(temp, file);
    } catch {
                                                                                 
                                                                                  
      fs.rmSync(file, { force: true });
      fs.renameSync(temp, file);
    } finally {
      try { fs.rmSync(temp, { force: true }); } catch {}
    }
  } catch {
                                                                                 
  }
}

function lastSeenRecordId(dir: string): string {
  try {
    const parsed = JSON.parse(fs.readFileSync(path.join(dir, STATE_FILE), 'utf8'));
    return typeof parsed?.recordId === 'string' ? parsed.recordId : '';
  } catch { return ''; }
}

export function observeUnseenWindowsPowerEvent(
  dir: string,
  event: WindowsPowerEvent | null,
  now = Date.now(),
): WindowsPowerEvent | null {
  if (!event) return null;
  if (lastSeenRecordId(dir) === event.recordId) return null;
                                                                               
                                               
  writeSeenState(dir, event);
  const age = now - event.timeMs;
  if (age < -5 * 60 * 1000 || age > MAX_EVENT_AGE_MS) return null;
  return event;
}

export function detectUnseenWindowsPowerEvent(dir: string): WindowsPowerEvent | null {
  if (process.platform !== 'win32') return null;
  try {
    const xml = execFileSync('wevtutil.exe', [
      'qe',
      'System',
      '/q:*[System[(EventID=41)]]',
      '/c:1',
      '/f:xml',
      '/rd:true',
    ], {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 4_000,
      maxBuffer: 256 * 1024,
    });
    return observeUnseenWindowsPowerEvent(dir, parseKernelPowerEventXml(xml));
  } catch {
    return null;
  }
}
