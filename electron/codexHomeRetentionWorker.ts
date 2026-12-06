import { maintainStoppedCodexHome, type MaintainStoppedCodexHomeInput } from './codexHomeRetention.js';

interface MaintenanceWorkerMessage {
  t: 'maintain';
  id: string;
  input: MaintainStoppedCodexHomeInput;
}

interface UtilityParentPort {
  on(event: 'message', callback: (event: { data?: unknown } | unknown) => void): void;
  postMessage(message: unknown): void;
}

                                                                               
                                                                               
                                                                                
const parentPort: UtilityParentPort | undefined = (process as unknown as { parentPort?: UtilityParentPort }).parentPort;
if (!parentPort) throw new Error('codexHomeRetentionWorker requires an Electron utility process');

parentPort.on('message', (event) => {
  const message = ((event && typeof event === 'object' && 'data' in event) ? event.data : event) as MaintenanceWorkerMessage;
  if (message?.t !== 'maintain' || typeof message.id !== 'string') return;
  void maintainStoppedCodexHome(message.input).then((receipt) => {
    parentPort.postMessage({ t: 'result', id: message.id, receipt });
  }).catch((error) => {
    parentPort.postMessage({
      t: 'error',
      id: message.id,
      error: error instanceof Error ? error.message : String(error),
    });
  });
});
