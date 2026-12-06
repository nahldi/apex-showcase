                                       
  
                                                                                
                                                                       
                                                                               
  
                                                                                   
                                                                                 
                                                                                
                                                                                   
                                                                               
                         
  
                             
import fs from 'node:fs';

const fail = (message) => {
  console.error(`check-operator-halt-resume: FAIL - ${message}`);
  process.exit(1);
};

const main = fs.readFileSync('electron/main.ts', 'utf8').replace(/\r\n/g, '\n');

                                          
if (!/const operatorHaltedSessions = new Map/.test(main)) {
  fail('operatorHaltedSessions map declaration is missing');
}

                                                                                 
                                                                                    
                              
const fnIdx = main.indexOf('async function maybeAutoResumeSession(');
if (fnIdx < 0) fail('maybeAutoResumeSession definition not found');
const haltGuardIdx = main.indexOf('operatorHaltedSessions.has(sid)) return', fnIdx);
if (haltGuardIdx < 0) {
  fail('maybeAutoResumeSession does not short-circuit on operatorHaltedSessions.has(sid)');
}
const mandateIdx = main.indexOf('elxrWorkMandate.has(sid)', fnIdx);
if (mandateIdx < 0) fail('maybeAutoResumeSession has no elxrWorkMandate.has(sid) check to order against');
if (!(haltGuardIdx < mandateIdx)) {
  fail('operator-halt guard must precede the first elxrWorkMandate.has(sid) mandate bypass');
}

                                                   
const cancelIdx = main.indexOf("ipcMain.handle('claude:cancel'");
if (cancelIdx < 0) fail("claude:cancel handler not found");
const cancelBody = main.slice(cancelIdx, cancelIdx + 1200);
if (!cancelBody.includes('operatorHaltSession(')) {
  fail('claude:cancel handler does not call operatorHaltSession(');
}

                                                         
const stopFnIdx = main.indexOf('function requestStopAfterCurrentTool(');
if (stopFnIdx < 0) fail('requestStopAfterCurrentTool not found');
const stopBody = main.slice(stopFnIdx, stopFnIdx + 1200);
if (!stopBody.includes('operatorHaltSession(')) {
  fail('requestStopAfterCurrentTool does not call operatorHaltSession(');
}

                                                                                
                                                               
const internalTurnIdx = main.indexOf('if (!internalTurn) {');
if (internalTurnIdx < 0) fail('genuine-operator-turn site (if (!internalTurn) {) not found');
const afterInternal = main.slice(internalTurnIdx);
const clearIdx = afterInternal.indexOf('operatorHaltedSessions.delete(');
if (clearIdx < 0) fail('no operatorHaltedSessions.delete( after the genuine-turn site');
const linesBetween = afterInternal.slice(0, clearIdx).split('\n').length;
if (linesBetween > 40) {
  fail(`operatorHaltedSessions.delete( is ${linesBetween} lines after if (!internalTurn) { (expected <= 40)`);
}

console.log('check-operator-halt-resume: PASS');
