                                               
                                                                                   
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const main = readFileSync(path.join(root, 'electron/main.ts'), 'utf8');
const titlebar = readFileSync(path.join(root, 'src/components/TitleBar.tsx'), 'utf8');
const css = readFileSync(path.join(root, 'src/index.css'), 'utf8');

const fail = (msg) => {
  console.error(`check-nav-titlebar-vision: FAIL - ${msg}`);
  process.exit(1);
};

                                                                              
                                                                    
const containment = main.match(/function installPrivilegedRendererContainment\([\s\S]*?\n\}/)?.[0] || '';
if (!/contents\.on\('will-navigate', blockAndRoute\)/.test(containment) || !/installPrivilegedRendererContainment\(win, shellUrl,/.test(main)) {
  fail('main must add a will-navigate handler on win.webContents (else agent links destroy the renderer)');
}
if (!/event\.preventDefault\(\)/.test(containment) || !/installPrivilegedRendererContainment\(win, shellUrl,[\s\S]{0,200}cab:navigate-browser/.test(main)) {
  fail('will-navigate must preventDefault and route http(s) to the browser pane (cab:navigate-browser)');
}
if (!/contents\.on\('did-navigate',[\s\S]{0,260}loadURL\(shellUrl\)/.test(containment)) {
  fail('main must add a did-navigate recovery that reloads the app shell if the top frame ever leaves index.html');
}

                        
if (!/name:\s*'watch_screen'/.test(main)) fail('watch_screen must be defined in TOOL_DEFS');
if (!/watch_screen:\s*'low'/.test(main)) fail('watch_screen must be TOOL_RISK low');
if (!/if \(name === 'watch_screen'\)/.test(main)) fail('watch_screen must have a dispatch handler');
if (!/imageToolResult\(\s*frames,/.test(main)) {
  fail('watch_screen dispatch must return imageToolResult(frames, ...) (the ordered multi-frame sequence)');
}
if (!/motion_capture target=/.test(main)) {
  fail('watch_screen must bracket its frames with a <motion_capture ...> marker so the model reads them as a sequence');
}
                                                                              
if (!/for \(let i = 0; i < maxFrames/.test(main)) {
  fail('watch_screen must loop to capture multiple frames over time');
}

                                                                                 
if (!/windowControlsOverlay/.test(titlebar)) {
  fail('TitleBar must detect the OS window-controls overlay (navigator.windowControlsOverlay)');
}
if (!/\{!wco && \(/.test(titlebar)) {
  fail('TitleBar must render its OWN min/max/close ONLY when the OS overlay is absent (!wco)');
}
if (!/wco \? 'titlebar-wco' : ''/.test(titlebar)) {
  fail('TitleBar must apply the .titlebar-wco reserve class when the overlay is active');
}
if (!/\.titlebar-wco\s*\{[\s\S]{0,260}titlebar-area-width/.test(css)) {
  fail('index.css .titlebar-wco must reserve the OS controls width via env(titlebar-area-width)');
}

console.log('check-nav-titlebar-vision: OK');
