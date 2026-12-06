                                                                                
                                                                                  
                                                                                  
                                                                               
                                                                                 
                                                                                
                                                                             
                                                                                
                                                                                 
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const fail = (m) => { console.error('check:retained-array-trim FAIL: ' + m); process.exit(1); };
const main = fs.readFileSync(path.join(root, 'electron/main.ts'), 'utf8');
const count = (re) => (main.match(re) || []).length;

function analyzeToolResultAppends(source) {
  const sf = ts.createSourceFile('main.ts', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const toolResultArrays = new Set();

  const hasToolResultLiteral = (node) => {
    let found = false;
    const visit = (child) => {
      if (ts.isStringLiteral(child) && child.text === 'tool_result') found = true;
      if (!found) ts.forEachChild(child, visit);
    };
    visit(node);
    return found;
  };

  const collectArrays = (node) => {
    if (ts.isCallExpression(node)
      && ts.isPropertyAccessExpression(node.expression)
      && node.expression.name.text === 'push'
      && ts.isIdentifier(node.expression.expression)
      && node.arguments.some(hasToolResultLiteral)) {
      toolResultArrays.add(node.expression.expression.text);
    }
    if (ts.isVariableDeclaration(node)
      && ts.isIdentifier(node.name)
      && node.initializer
      && hasToolResultLiteral(node.initializer)) {
      toolResultArrays.add(node.name.text);
    }
    ts.forEachChild(node, collectArrays);
  };
  collectArrays(sf);

  const contentCarriesToolResults = (node) => {
    let found = false;
    const visit = (child) => {
      if (ts.isIdentifier(child) && toolResultArrays.has(child.text)) found = true;
      if (!found) ts.forEachChild(child, visit);
    };
    visit(node);
    return found;
  };

  const property = (object, name) => object.properties.find((p) =>
    ts.isPropertyAssignment(p)
    && ((ts.isIdentifier(p.name) && p.name.text === name) || (ts.isStringLiteral(p.name) && p.name.text === name)));
  const candidates = [];
  const visitAssignments = (node) => {
    if (ts.isBinaryExpression(node)
      && node.operatorToken.kind === ts.SyntaxKind.EqualsToken
      && ts.isIdentifier(node.left)
      && node.left.text === 'messages') {
      const wrapped = ts.isCallExpression(node.right)
        && ts.isIdentifier(node.right.expression)
        && node.right.expression.text === 'pruneRetainedMessages';
      const appendArray = wrapped ? node.right.arguments[0] : node.right;
      if (appendArray && ts.isArrayLiteralExpression(appendArray)
        && appendArray.elements.some((e) => ts.isSpreadElement(e) && e.expression.getText(sf) === 'messages')) {
        const userTurn = appendArray.elements.find((e) => {
          if (!ts.isObjectLiteralExpression(e)) return false;
          const role = property(e, 'role');
          const content = property(e, 'content');
          return role && ts.isStringLiteral(role.initializer) && role.initializer.text === 'user'
            && content && contentCarriesToolResults(content.initializer);
        });
        if (userTurn) {
          candidates.push({
            wrapped,
            rightStart: node.right.getStart(sf),
            rightEnd: node.right.end,
            arrayText: appendArray.getText(sf),
          });
        }
      }
    }
    ts.forEachChild(node, visitAssignments);
  };
  visitAssignments(sf);
  return {
    total: candidates.length,
    wrapped: candidates.filter((c) => c.wrapped).length,
    unwrapped: candidates.filter((c) => !c.wrapped).length,
    firstWrapped: candidates.find((c) => c.wrapped),
  };
}

                                                                                     
if (!/function pruneRetainedMessages\(messages: any\[\]\): any\[\]/.test(main)) fail('must define pruneRetainedMessages(messages)');
if (!/boundRetainedToolResultMedia\(messages\)[\s\S]{0,140}?clearStaleToolResults\(pruneOldScreenshots\(out, 2\)\)/.test(main)) fail('pruneRetainedMessages must aggregate-bound media, then keep at most 2 older blocks while protecting the current user turn');
                                                                       
if (!/function approxMessagesBytes\(/.test(main)) fail('must have approxMessagesBytes() for the safety valve');
if (!/32 \* 1024 \* 1024/.test(main)) fail('pruneRetainedMessages must have a 32MB retained-bytes safety valve');
                                                                               
                                                                               
                                    
if (!/const trimmedForWire = clearStaleToolResults\(pruneOldScreenshots\(bodyMessages, 2\)\)/.test(main)) fail('outbound model payload must use the same 2-older-media window');

                                                                             
                                                                                     
                                                                                      
const trimCoverage = analyzeToolResultAppends(main);
if (trimCoverage.total === 0) fail('found no retained tool_result appends to guard');
if (trimCoverage.wrapped !== trimCoverage.total) {
  fail(`only ${trimCoverage.wrapped}/${trimCoverage.total} retained tool_result appends use pruneRetainedMessages`);
}
if (trimCoverage.unwrapped !== 0) fail(`found ${trimCoverage.unwrapped} structurally UN-wrapped tool_result append(s)`);
const wrapped = trimCoverage.wrapped;
                                                                               
                                                         
const unwrapped = count(/\n\s*messages = \[\.\.\.messages, \{ role: 'user', content: toolResults \}\];/g);
if (unwrapped !== 0) fail(`found ${unwrapped} UN-wrapped tool_result append(s) - every loop must trim its retained array (else that loop still leaks)`);

const mutationTarget = trimCoverage.firstWrapped;
if (!mutationTarget) fail('mutation setup could not find a wrapped tool_result append');
const mutatedMain = main.slice(0, mutationTarget.rightStart)
  + mutationTarget.arrayText
  + main.slice(mutationTarget.rightEnd);
const mutatedCoverage = analyzeToolResultAppends(mutatedMain);
if (mutatedCoverage.unwrapped !== 1 || mutatedCoverage.wrapped !== trimCoverage.wrapped - 1) {
  fail('mutation tooth failed: removing one pruneRetainedMessages wrapper was not detected');
}

                                                                               
                                                                                  
const prune = (main.match(/function pruneOldScreenshots\(msgs: any\[\], keep: number\): any\[\][\s\S]*?\n\}/) || [''])[0];
if (!/placeholder\(/.test(prune)) fail('pruneOldScreenshots must REPLACE old media with a placeholder (keep the block), never delete it');
const clear = (main.match(/function clearStaleToolResults\([\s\S]*?\n\}/) || [''])[0];
if (!/content\[bi\] = \{ \.\.\.blk, content:/.test(clear)) fail('clearStaleToolResults must keep the tool_result block ({...blk}) so tool_use_id survives (pairing safe)');

                                           
const DASH = new RegExp('[' + String.fromCharCode(0x2014, 0x2013) + ']');
if (DASH.test(fs.readFileSync(path.join(root, 'scripts/check-retained-array-trim.mjs'), 'utf8'))) fail('this guard contains an em/en dash');

console.log(`check:retained-array-trim OK (${wrapped} loops trimmed, 0 unwrapped)`);
