import { parentPort, workerData } from 'node:worker_threads';
import { SessionMessageStore } from './sessionStore.js';

const workerPort = parentPort;
if (!workerPort) throw new Error('sessionPersistenceWorker must run in a worker thread');

type Operation =
  | 'has'
  | 'byteSize'
  | 'messageCount'
  | 'read'
  | 'readTail'
  | 'readRange'
  | 'write'
  | 'writeWindowed'
  | 'remove'
  | 'listIds'
  | 'prune'
  | 'testDelay'
  | 'testCrash';
type Request = { requestId: number; operation: Operation; payload?: any };
type Reply = {
  requestId: number;
  ok: boolean;
  result?: unknown;
  error?: { code: string; message: string };
};
type PersistenceWorkerData = { userDataDir?: unknown; allowTestOperations?: unknown };

const data = workerData as PersistenceWorkerData;
if (typeof data?.userDataDir !== 'string' || !data.userDataDir) {
  throw new Error('sessionPersistenceWorker requires userDataDir');
}

                                                                            
                                                                               
const store = new SessionMessageStore(data.userDataDir);
const allowTestOperations = data.allowTestOperations === true;

function fail(requestId: number, error: unknown): Reply {
  return {
    requestId,
    ok: false,
    error: {
      code: 'WORKER_OPERATION_FAILED',
      message: error instanceof Error ? error.message : String(error),
    },
  };
}

async function execute(request: Request): Promise<Reply> {
  const { requestId, operation, payload } = request;
  if (!Number.isInteger(requestId) || requestId < 1) return fail(requestId, new Error('invalid requestId'));
  try {
    let result: unknown;
    switch (operation) {
      case 'has': result = store.has(payload?.id); break;
      case 'byteSize': result = store.byteSize(payload?.id); break;
      case 'messageCount': result = store.messageCount(payload?.id); break;
      case 'read': result = store.read(payload?.id); break;
      case 'readTail': result = store.readTail(payload?.id, payload?.n); break;
      case 'readRange': result = store.readRange(payload?.id, payload?.start, payload?.count); break;
      case 'write': result = store.write(payload?.id, payload?.messages); break;
      case 'writeWindowed': result = store.writeWindowed(payload?.id, payload?.windowStart, payload?.tailMessages); break;
      case 'remove': {
        store.remove(payload?.id);
        if (store.has(payload?.id) || store.byteSize(payload?.id) > 0) {
          throw new Error(`session ${String(payload?.id)} removal was not durable`);
        }
        result = undefined;
        break;
      }
      case 'listIds': result = store.listIds(); break;
      case 'prune': result = store.prune(new Set(Array.isArray(payload?.liveIds) ? payload.liveIds : [])); break;
      case 'testDelay': {
        if (!allowTestOperations) throw new Error('test operations are disabled');
        const milliseconds = Math.max(0, Math.min(10_000, Math.floor(Number(payload?.milliseconds) || 0)));
        await new Promise((resolve) => setTimeout(resolve, milliseconds));
        result = undefined;
        break;
      }
      case 'testCrash': {
        if (!allowTestOperations) throw new Error('test operations are disabled');
        process.exit(73);
      }
      default: throw new Error(`unknown operation: ${String(operation)}`);
    }
    return { requestId, ok: true, result };
  } catch (error) {
    return fail(requestId, error);
  }
}

                                                                            
let sequence = Promise.resolve();
workerPort.on('message', (request: Request) => {
  sequence = sequence
    .then(() => execute(request))
    .then((reply) => workerPort.postMessage(reply))
    .catch((error) => workerPort.postMessage(fail(request?.requestId, error)));
});

workerPort.postMessage({ ready: true });
