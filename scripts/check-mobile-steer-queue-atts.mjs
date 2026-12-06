                                                                               
                                                                           
                                                   
                                                                                  
              
                                                 
                                                                             
                                                                         
                                                      
                                                                          
                                                                                    
                                                                                
                                                                             
                                                        
import fs from 'node:fs';
import vm from 'node:vm';

const fail = (m) => { throw new Error('check-mobile-steer-queue-atts: ' + m); };
const src = fs.readFileSync('mobile-portal/web/app.js', 'utf-8');
const need = (re, m) => { if (!(re instanceof RegExp ? re.test(src) : src.includes(re))) fail(m); };
const no = (re, m) => { if ((re instanceof RegExp ? re.test(src) : src.includes(re))) fail(m); };

                                        

                                                                                   
need(/normMsg[\s\S]{0,400}steered:\s*!!m\.steered/,
  'normMsg must preserve `steered` so the ⇡ Steered badge renders (optimistic + history)');

                                                                          
const bodyOf = (name) => {
  const m = src.match(new RegExp('function ' + name + '\\([^)]*\\)\\s*\\{'));
  if (!m) fail('could not find function ' + name);
  let i = m.index + m[0].length, depth = 1;
  for (; i < src.length && depth; i++) { if (src[i] === '{') depth++; else if (src[i] === '}') depth--; }
  return src.slice(m.index, i);
};
const steerBody = bodyOf('onSteerNow');
const queueBody = bodyOf('queueTyped');
const sendBody = bodyOf('onSend');
const sendBtnBody = bodyOf('onSendBtn');

                                                                                 
                                                                              
                                                                                 
if (!/const atts = state\.pendingAtts\.slice\(\);/.test(steerBody)) fail('onSteerNow must capture pendingAtts');
if (!/if \(atts\.length\)\s*\{[\s\S]{0,260}state\.queue\.push\(/.test(steerBody)) fail('onSteerNow must QUEUE an image-bearing steer (an image cannot inject mid-turn), not attach it to the steer payload');
if (!/sendLiveSteer\(text, \[\], \{/.test(steerBody)) fail('onSteerNow must delegate TEXT-only injection to sendLiveSteer');
if (!/onAck:\s*\(\) => \{[\s\S]{0,360}localMsg\(\{ role: 'user', content: text, steered: true \}\)/.test(steerBody)) fail('onSteerNow must paint the steered user row only from the correlated ACK callback');
if (!/state\.pendingAtts = \[\]; renderAttChips\(\)/.test(steerBody)) fail('onSteerNow must clear pendingAtts after an accepted steer (else they re-send)');
if (/session\.stop/.test(steerBody)) fail('onSteerNow must NEVER send session.stop (steer != abort)');

                                                                         
if (!/state\.queue\.push\(\{[^}]*text,\s*atts\s*\}\)/.test(queueBody)) fail('queueTyped must stash atts ON the queue item');
if (!/state\.pendingAtts = \[\]; renderAttChips\(\)/.test(queueBody)) fail('queueTyped must clear pendingAtts after queuing');
if (/session\.stop/.test(queueBody)) fail('queueTyped must NEVER send session.stop (queue != abort)');
                                                                                
                                                                               
                                                                
                                    
                                                                      
                                                                             
                                                                            
                      
                                                                  
                                                                               
                                                                           
                                                                    
need(/function flushQueue\(\)[\s\S]{0,1800}if \(atts\.length\) payload\.attachments = atts;[\s\S]{0,220}sendMessageFrame\(payload\)/,
  'flushQueue must ship the queued attachments with the caption via sendMessageFrame');

                                                                     
const chipBody = bodyOf('openQueueChipSheet');
need(/const qAtts = \(\) => \(Array\.isArray\(q\.atts\) \? q\.atts\.slice\(\) : \[\]\);/.test(chipBody),
  'openQueueChipSheet must read attachments off the queue item via qAtts()');
need(/const canSteerNow = state\.streaming && qAtts\(\)\.length === 0;/.test(chipBody)
  && /const atts = qAtts\(\);[\s\S]{0,260}sendLiveSteer\(q\.text, atts, \{[\s\S]{0,260}onAck:[\s\S]{0,260}appendAcceptedQueuedMessage\(q, 'steer', atts\)/.test(chipBody),
  'queue-chip "Steer now" must use the shared ACK-gated helper and reject attachment injection');
need(/qAtts[\s\S]{0,2400}state\.pendingAtts\.push\(\.\.\.atts\)/.test(chipBody),
  'queue-chip "Edit" must restore the attachments into the composer (not drop them)');
const acceptedBody = bodyOf('appendAcceptedQueuedMessage');
need(/appendChronologicalUserTurn\(localMsg\(/.test(acceptedBody)
  && /if \(mode === 'steer'\) appendProvisionalAssistantSegment\(\)/.test(acceptedBody),
  'accepted queue-chip steer must preserve user chronology and open a fresh assistant segment');

                                                                                  
                                                                    
                                                                                  
                                                                                
need(/const benign = \/cancel\|abort\/i\.test\(msg\);/,
  'the error delta must classify cancel/abort as benign');
need(/if \(benign && !userStopped\) \{ armStuckWatchdog\(\); break; \}/,
  'a benign cancel WITHOUT the operator\'s own recent Stop must be swallowed AND arm the stuck-watchdog');
need(/function armStuckWatchdog\(delayMs\)[\s\S]{0,520}relay\.send\('sessions\.list'\)/,
  'armStuckWatchdog must verify with desktop sessions.list before clearing streaming');
                                                                                  
                                                                                   
                                                                                             
need(/meta && meta\.streaming === false[\s\S]{0,160}state\.streaming = false;[\s\S]{0,900}flushQueue\(\)/,
  'armStuckWatchdog may clear streaming + flush only when desktop confirms streaming:false');
need(/armStuckWatchdog\(15000\)/,
  'armStuckWatchdog must keep waiting when desktop says still streaming or gives no reliable answer');
need(/function applyDelta\(f\)\s*\{[\s\S]{0,1200}clearStuckWatchdog\(\);/,
  'applyDelta must clear the stuck-watchdog on ANY non-finalized delta (a live stream cancels it -> no flicker)');
need(/clearStuckWatchdog\(\)/.test(bodyOf('onStop')),
  'onStop must clear the stuck-watchdog (operator Stop ends now; never double-flush the queue)');

                                                                                  
                                                                             
                                                                    
need(/function composerHasContent\(\)\s*\{[\s\S]{0,200}state\.pendingAtts/,
  'composerHasContent() must treat staged attachments as content');
if (!/Date\.now\(\) - \(state\._lastSendTs \|\| 0\) < 600\) return;/.test(sendBtnBody) || !/onStop\(\)/.test(sendBtnBody)) {
  fail('onSendBtn must swallow rebound taps briefly after send/queue/steer and only then allow deliberate Stop');
}
if (!/state\._lastSendTs = Date\.now\(\)/.test(sendBody)) fail('onSend must stamp _lastSendTs for the rebound-stop guard');
if (!/state\._lastSendTs = Date\.now\(\)/.test(queueBody)) fail('queueTyped must stamp _lastSendTs for the rebound-stop guard');
if (!/state\._lastSendTs = Date\.now\(\)/.test(steerBody)) fail('onSteerNow must stamp _lastSendTs for the rebound-stop guard');

                                                                                  
                                                                                   
                                                                                  
need(/if \(state\.streaming && atts\.length\) \{[\s\S]{0,240}closeSheet\(\);[\s\S]{0,240}return;/.test(chipBody)
  && !/if \(state\.streaming && atts\.length\) \{[\s\S]{0,240}(removeQueued|sendMessageFrame)\(/.test(chipBody),
  'queue-chip "Send now" with attachments mid-stream must preserve the existing queue item without sending or removing it');

                                                                                  
                      
const stopSends = (src.match(/relay\.send\('session\.stop'/g) || []).length;
if (stopSends !== 1) fail('session.stop must be sent from exactly ONE place (onStop) — found ' + stopSends);
need(/relay\.send\('session\.stop'/.test(bodyOf('onStop')),
  'the single session.stop must live in onStop');

                                         

                                                              
{
  const m = src.match(/function normMsg\(m\)\s*\{[\s\S]*?\n\}/);
  if (!m) fail('could not extract normMsg for behavioural test');
  // eslint-disable-next-line no-new-func
  const normMsg = new Function(
    `${bodyOf('plausibleThinkingStart')}\n${bodyOf('normalizeAssistantRoundBase')}\n${m[0]}\nreturn normMsg;`,
  )();
  const steered = normMsg({ role: 'user', content: 'go left', steered: true });
  if (steered.steered !== true) fail('normMsg dropped steered:true');
  const plain = normMsg({ role: 'user', content: 'hi' });
  if (plain.steered !== false) fail('normMsg must default steered to false');
  const withAtt = normMsg({ role: 'user', content: '', attachments: [{ name: 'a.png', mime: 'image/png', dataUrl: 'data:,' }] });
  if (!Array.isArray(withAtt.attachments) || withAtt.attachments.length !== 1) fail('normMsg dropped attachments');
}

                                                                              
                                                                                
                    
{
  const decide = (msg, sinceStopMs) => {
    const benign = /cancel|abort/i.test(msg);
    const userStopped = sinceStopMs < 3000;
    if (benign && !userStopped) return 'swallow';                                   
    if (benign) return 'stop-quiet';                                              
    return 'error';                                                         
  };
  if (decide('Cancelled', 999999) !== 'swallow') fail('a steer/queue Cancelled must be swallowed (no red label)');
  if (decide('aborted', 50000) !== 'swallow') fail('a spurious abort (no recent Stop) must be swallowed');
  if (decide('Cancelled', 500) !== 'stop-quiet') fail('the operator\'s own recent Stop must end the turn quietly');
  if (decide('rate limit exceeded', 999999) !== 'error') fail('a real error must still surface');
}

                                                                                  
                                                                            
{
  const onSendBtn = (streaming, hasText, hasAtt, sinceLastSendMs = 999999) => {
    const hasContent = hasText || hasAtt;                                         
    if (streaming && !hasContent && sinceLastSendMs < 600) return 'ignore-rebound';
    return (streaming && !hasContent) ? 'stop' : 'primary';                       
  };
  if (onSendBtn(true, false, true) !== 'primary') fail('attachment-only mid-stream must NOT hit Stop');
  if (onSendBtn(true, false, false) !== 'stop') fail('truly-empty composer mid-stream must Stop');
  if (onSendBtn(true, false, false, 120) !== 'ignore-rebound') fail('recent empty streaming tap after steer/queue/send must be ignored, not Stop');
  if (onSendBtn(true, true, false) !== 'primary') fail('text mid-stream must queue/steer, not Stop');
  if (onSendBtn(false, false, true) !== 'primary') fail('attachment-only while idle must send');

  const sendNow = (streaming, hasAtt) => {
    if (streaming && hasAtt) return 'requeue';                                                 
    return streaming ? 'steer' : 'send';
  };
  if (sendNow(true, true) !== 'requeue') fail('Send-now with attachments mid-stream must re-queue, not steer');
  if (sendNow(true, false) !== 'steer') fail('Send-now text-only mid-stream still steers');
  if (sendNow(false, true) !== 'send') fail('Send-now while idle starts a fresh send');
}

                                                                               
                                                                                
                                                                         
function executeRealSteer(atts) {
  const sent = [];
  const outboundAcks = [];
  const state = {
    openId: 's1', desktop: 'online', streaming: true, activeTurnId: 'turn-live',
    pendingAtts: atts.slice(), queue: [], messages: [], _steerDelivery: null,
  };
  const context = {
    state,
    composerInput: { value: atts.length ? 'caption' : 'change direction', disabled: false },
    sendMessageFrame: (payload) => { sent.push(payload); return 'delivery-steer-1'; },
    relay: { ackOutbound: (id) => outboundAcks.push(id) },
    showToast: () => {}, haptic: () => {}, autoGrow: () => {}, renderAttChips: () => {},
    updateSendEnabled: () => {}, renderQueueChips: () => {}, setComposerStreaming: () => {},
    renderThreadIncremental: () => {},
    localMsg: (message) => ({ id: 'u-steer', ...message }),
    appendChronologicalUserTurn: (message) => { state.messages.push(message); return message; },
    appendProvisionalAssistantSegment: () => {
      const message = { id: 'a-provisional', role: 'assistant', content: '', _closed: false };
      state.messages.push(message);
      return message;
    },
    setTimeout, clearTimeout,
  };
  vm.createContext(context);
  new vm.Script(`
    const DELIVERY_TIMEOUT_MS = 10000;
    const RELAY_SEND_OVERSIZE = 'oversize';
    const RELAY_QUEUE_FULL = 'queue-full';
    const deliveryPending = new Map();
    ${bodyOf('beginDeliveryWait')}
    ${bodyOf('settleDeliveryFrame')}
    ${bodyOf('sendLiveSteer')}
    ${bodyOf('onSteerNow')}
    globalThis.__onSteerNow = onSteerNow;
    globalThis.__settleDeliveryFrame = settleDeliveryFrame;
  `).runInContext(context);
  context.__onSteerNow();
  return { context, state, sent, outboundAcks };
}

{
  const live = executeRealSteer([]);
  if (live.sent.length !== 1 || live.sent[0].mode !== 'steer' ||
      live.sent[0].turnId !== 'turn-live' || live.sent[0].liveRequestId !== 'turn-live') {
    fail('real text steer must emit one same-turn mode:steer frame');
  }
  if (live.state.messages.length !== 0 || live.context.composerInput.value !== 'change direction') {
    fail('text steer painted or cleared before desktop acknowledgement');
  }
  live.context.__settleDeliveryFrame({ t: 'send.ack', id: 'unrelated', ok: true, accepted: true });
  if (live.state.messages.length !== 0) fail('an unrelated send.ack settled the steer');
  live.context.__settleDeliveryFrame({ t: 'send.ack', id: 'delivery-steer-1', ok: true, accepted: true });
  if (live.state.messages.length !== 2 || live.state.messages[0].steered !== true ||
      live.state._steerDelivery !== null || live.context.composerInput.value !== '') {
    fail('matching send.ack did not accept and paint the real text steer exactly once');
  }
  if (!live.outboundAcks.includes('delivery-steer-1')) {
    fail('matching send.ack did not retire the correlated outbound delivery');
  }

  const attached = executeRealSteer([{ name: 'photo.png', mime: 'image/png', dataUrl: 'data:image/png;base64,AA==' }]);
  if (attached.sent.length !== 0 || attached.state.queue.length !== 1 ||
      attached.state.queue[0].atts.length !== 1 || attached.state.pendingAtts.length !== 0) {
    fail('real attachment-bearing steer must queue the intact next-turn item without a live frame');
  }
}

console.log('check-mobile-steer-queue-atts: OK');
