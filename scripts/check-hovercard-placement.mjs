                                                                              
                                                                        
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
                                                                                      
                                                           
const src = readFileSync(path.join(root, 'src/components/ChatPane.tsx'), 'utf8').replace(/\r\n/g, '\n');
const fails = [];
const need = (c, m) => { if (!c) fails.push(m); };

const m = src.match(/function AvatarWithCard\([\s\S]*?\n}\n/);
need(!!m, 'AvatarWithCard component must exist');
const body = m ? m[0] : '';

                                                                                       
need(/roomRight\s*=\s*r\.right\s*\+\s*GAP\s*\+\s*CARD_W\s*<=\s*window\.innerWidth/.test(body),
  'place() must decide horizontal room off r.right (side placement)');
need(/left\s*=\s*roomRight[\s\S]*?r\.right\s*\+\s*GAP[\s\S]*?r\.left\s*-\s*GAP\s*-\s*CARD_W/.test(body),
  'place() must anchor the card beside the avatar (right, flipping left when no room)');

                                                                     
need(!/const below\s*=\s*r\.bottom\s*\+\s*GAP\s*\+\s*CARD_H/.test(body),
  'the old below-the-avatar placement must NOT return (it dropped the card over the composer)');

                                                                                
                                                                                   
need(/document\.addEventListener\('pointermove',\s*onPointer,\s*true\)/.test(body),
  'a document-level pointermove guard must dismiss the card when the cursor leaves the avatar');
need(/e\.clientX\s*<\s*r\.left\s*\|\|\s*e\.clientX\s*>\s*r\.right/.test(body),
  'the pointer guard must hide when the cursor is outside the avatar rect');

                                                                               
                                                                             
                                                                   



need(/className="relative shrink-0 self-start mt-0\.5"/.test(body),
  'the avatar wrapper must carry self-start so it does not stretch to the tall message row (card-below-pfp bug)');
need(/const avatarRef = useRef<HTMLDivElement>\(null\)/.test(body),
  'a dedicated avatarRef must ref the inner 28px avatar for measurement');
need(/<div\s+ref=\{avatarRef\}[\s\S]{0,180}?className="w-7 h-7/.test(body),
  'avatarRef must be attached to the inner 28px avatar div');
need(/\(avatarRef\.current \|\| ref\.current\)\?\.getBoundingClientRect\(\)/.test(body),
  'place() and the pointer guard must measure the inner avatar (avatarRef), not the stretched wrapper');

if (fails.length) {
  console.error('check-hovercard-placement: FAIL');
  for (const f of fails) console.error('  - ' + f);
  process.exit(1);
}
console.log('check-hovercard-placement: OK');
