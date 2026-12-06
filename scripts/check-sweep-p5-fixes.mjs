                                                                      
                                                                                      
                                                                                
                                                                               
                                                                                       
                                                   
                                                                                        
                                       
                                                                                
                                                 
                                                                                    
                                                                                      
                                                                                         
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rd = (p) => readFileSync(path.join(root, p), 'utf8').replace(/\r\n/g, '\n');
const chat = rd('src/components/ChatPane.tsx');
const embed = rd('electron/appEmbed.ts');
const sessions = rd('src/stores/sessions.ts');
const main = rd('electron/main.ts');
const app = rd('src/App.tsx');
const fails = [];
const need = (c, m) => { if (!c) fails.push(m); };

function findWholeEmbedQuitTeardown(source) {
  const sf = ts.createSourceFile('main.ts', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  let quitCallback = null;
  const visitQuit = (node) => {
    if (ts.isCallExpression(node)
      && ts.isPropertyAccessExpression(node.expression)
      && node.expression.expression.getText(sf) === 'app'
      && node.expression.name.text === 'on'
      && ts.isStringLiteral(node.arguments[0])
      && node.arguments[0].text === 'before-quit'
      && node.arguments[1]?.getText(sf).includes('teardownEmbed')) {
      quitCallback = node.arguments[1];
    }
    ts.forEachChild(node, visitQuit);
  };
  visitQuit(sf);
  if (!quitCallback) return { ok: false };

  let found = null;
  const visitLoop = (node) => {
    if (found || !ts.isForOfStatement(node)) {
      if (!found) ts.forEachChild(node, visitLoop);
      return;
    }
    const iterable = node.expression.getText(sf).replace(/\s+/g, '');
    const wholeCollection = new Set([
      'embeds',
      'embeds.entries()',
      'embeds.keys()',
      'Array.from(embeds.entries())',
      'Array.from(embeds.keys())',
    ]).has(iterable);
    if (!wholeCollection) {
      ts.forEachChild(node, visitLoop);
      return;
    }

    let idName = null;
    const binding = node.initializer.declarations?.[0]?.name;
    if (binding && ts.isIdentifier(binding)) idName = binding.text;
    if (binding && ts.isArrayBindingPattern(binding) && binding.elements[0] && ts.isBindingElement(binding.elements[0]) && ts.isIdentifier(binding.elements[0].name)) {
      idName = binding.elements[0].name.text;
    }
    let hasSubsetContinue = false;
    const findContinue = (child) => {
      if (ts.isContinueStatement(child)) hasSubsetContinue = true;
      ts.forEachChild(child, findContinue);
    };
    findContinue(node.statement);
    const inspect = (child, guarded = false) => {
      const nextGuarded = guarded || ts.isIfStatement(child) || ts.isConditionalExpression(child);
      if (ts.isCallExpression(child)
        && ts.isIdentifier(child.expression)
        && child.expression.text === 'teardownEmbed'
        && child.arguments[0]?.getText(sf) === idName) {
        found = {
          ok: child.arguments[1]?.kind === ts.SyntaxKind.TrueKeyword && !nextGuarded && !hasSubsetContinue,
          killArgStart: child.arguments[1]?.getStart(sf),
          killArgEnd: child.arguments[1]?.end,
        };
        return;
      }
      ts.forEachChild(child, (nested) => inspect(nested, nextGuarded));
    };
    inspect(node.statement);
  };
  ts.forEachChild(quitCallback, visitLoop);
  return found || { ok: false };
}

                                  
need(/onError\(reqId,[\s\S]*?voiceCallRef\.current[\s\S]*?finishSpeak\(\)/.test(chat), 'the onError handler must resume a live voice call (finishSpeak) so an errored turn does not strand the mic');

                                                                
need(/interface Pending \{[^}]*settled: boolean/.test(embed), 'Pending must carry a mandatory settled flag for exactly-once resolution');
need(/const pending = this\.queue\.splice\(0\)/.test(embed), 'generation retirement must atomically drain every queued command');
need(/this\.retireHelper\(child, 'embed helper reset after command timeout', true\)/.test(embed), 'a timeout must retire the poisoned helper generation');
need(/if \(this\.child !== child\) return;/.test(embed), 'retired helper output/events must be scoped by child generation identity');
need(/private async send[\s\S]*?const started = await this\.start\(\)/.test(embed), 'the next command must lazily start a fresh helper generation');
need(!/SETTLED placeholder|stays in the queue as a/.test(embed), 'the obsolete forever-placeholder timeout contract must be gone');

                                          
need(/normalizeEffortForModel/.test(sessions), 'setModel must import + use normalizeEffortForModel');
need(/patch\.effort = normalizeEffortForModel\(s\.effort as any, model\)/.test(sessions), 'setModel must snap effort to the new provider ladder');
need(/Object\.assign\(patch, normalizeSessionFastFlags\(/.test(sessions), 'setModel must clear a stale Fast when leaving an Opus model (via provider-aware normalizeSessionFastFlags)');

                              
need(/const stampS = useSessions\.getState\(\)\.sessions\.find\(\(x\) => x\.id === s\.id\) \|\| s;/.test(chat), 'the assistant stamp must read the LIVE session, not the stale pre-await closure');
need(/const stampModel = turnParticipant \? turnParticipant\.model : stampS\.model;[\s\S]{0,120}const stampProvider = turnParticipant \? turnParticipant\.provider : stampS\.provider;[\s\S]{0,500}model: stampModel,[\s\S]{0,100}provider: stampProvider,[\s\S]{0,180}effort: turnParticipant \? turnParticipant\.effort : \(stampS\.fast \? 'fast' : stampS\.effort\)/.test(chat), 'the stamp must derive model/provider/effort from the live session or per-turn chatroom participant');

                                                 
need(/isOverloadError\(m\.error\) && \/opus\/i\.test\(m\.model \|\| sessionModel\)/.test(chat), 'the Retry-on-Sonnet button must gate on the failed message model (m.model), not just the current session model');

                                                                        
need(/isolated\?: boolean;/.test(main), 'EmbedEntry must carry an isolated flag');
const embedQuitTeardown = findWholeEmbedQuitTeardown(main);
need(embedQuitTeardown.ok, 'before-quit must traverse the whole embeds collection and call teardownEmbed(id, true) unconditionally');
if (embedQuitTeardown.killArgStart != null) {
  const mutated = main.slice(0, embedQuitTeardown.killArgStart)
    + 'false'
    + main.slice(embedQuitTeardown.killArgEnd);
  need(!findWholeEmbedQuitTeardown(mutated).ok,
    'mutation tooth: narrowing every-embed process teardown to restore-only must break the guard');
} else {
  need(false, 'mutation setup could not locate the every-embed killProc argument');
}

                                
need(/if \(paletteOpen\) \{[\s\S]*?paletteBind = userBinds\['palette'\][\s\S]*?handlers\.palette\(\)/.test(app), 'the modal-bail must let the palette toggle bind through when the palette is open');

if (fails.length) {
  console.error('check-sweep-p5-fixes: FAIL');
  for (const f of fails) console.error('  - ' + f);
  process.exit(1);
}
console.log('check-sweep-p5-fixes: OK');
