                                                                                  
                                                                            
                                                                                 
                                                                           
                                                                               
                                                                                      
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rd = (p) => readFileSync(path.join(root, p), 'utf8').replace(/\r\n/g, '\n');
const mod = rd('electron/toolSchemaSanitize.ts');
const main = rd('electron/main.ts');
const fails = [];
const need = (c, m) => { if (!c) fails.push(m); };

                     
need(/export function sanitizeTopLevelToolSchema\(/.test(mod), 'toolSchemaSanitize must export sanitizeTopLevelToolSchema');
need(/export function sanitizeToolsForAnthropic</.test(mod), 'toolSchemaSanitize must export sanitizeToolsForAnthropic');
                                                                        
need(/\['oneOf', 'allOf', 'anyOf'\]/.test(mod), 'sanitizer must look for all three top-level union keys');
need(/type: 'object'/.test(mod), 'sanitizer must produce a type:object schema');
                                                                                 
                                                                                 
need(/if \(!unionKey\) return schema;/.test(mod), 'a schema with no ROOT union must be returned unchanged (nested unions preserved)');
                                                                    
need(/unionKey === 'allOf' && Array\.isArray\(b\.required\)/.test(mod), 'allOf must merge required fields; oneOf/anyOf must not');

                                                                            
need(/import \{ sanitizeToolsForAnthropic \} from '\.\/toolSchemaSanitize\.js'/.test(main), 'main must import sanitizeToolsForAnthropic');
                                                                                  
                                                      
need(
  /const tools = sanitizeToolsForAnthropic\(body\.tools as[\s\S]{0,160}cache_control: EPHEMERAL[\s\S]{0,40}body\.tools = tools;/.test(main),
  'main must sanitize body.tools via sanitizeToolsForAnthropic immediately before the cache_control write',
);
                                                                                       
need(!/const tools = \(body\.tools as Array<Record<string, unknown>>\)\.slice\(\);/.test(main),
  'the old un-sanitized body.tools .slice() must be replaced by the sanitizer');

if (fails.length) {
  console.error('check-tool-schema-sanitize: FAIL');
  for (const f of fails) console.error('  - ' + f);
  process.exit(1);
}
console.log('check-tool-schema-sanitize: OK');
