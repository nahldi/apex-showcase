                                                         
                                                                 
const { app, BrowserWindow } = require('electron');
const fs = require('fs');

const inSvg = process.argv[2];
const outPng = process.argv[3];
const size = parseInt(process.argv[4] || '512', 10);

app.disableHardwareAcceleration();
let deadline;
app.whenReady().then(async () => {
  let win;
  try {
    if (!inSvg || !outPng || !Number.isInteger(size) || size <= 0) throw new Error('usage: electron render-svg.cjs <input.svg> <output.png> <size>');
    const svg = fs.readFileSync(inSvg, 'utf-8');
    win = new BrowserWindow({
      width: size,
      height: size,
      show: false,
      transparent: true,
      frame: false,
      useContentSize: true,
    });
    const html =
      '<!doctype html><html><head><meta charset="utf-8"><style>' +
      'html,body{margin:0;padding:0;width:' + size + 'px;height:' + size + 'px;background:transparent;overflow:hidden}' +
      'svg{width:' + size + 'px;height:' + size + 'px;display:block}</style></head><body>' + svg + '</body></html>';
    await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
    await new Promise((resolve) => setTimeout(resolve, 900));
    const image = await win.webContents.capturePage();
    fs.writeFileSync(outPng, image.toPNG());
    console.log('WROTE ' + outPng + ' ' + size + 'x' + size);
    clearTimeout(deadline);
    app.exit(0);
  } catch (error) {
    console.error('CAPTURE_FAIL ' + (error?.message || error));
    clearTimeout(deadline);
    app.exit(1);
  } finally {
    try { win?.destroy(); } catch {}
  }
}).catch((error) => {
  console.error('CAPTURE_FAIL ' + (error?.message || error));
  clearTimeout(deadline);
  app.exit(1);
});
deadline = setTimeout(() => {
  console.error('CAPTURE_FAIL render deadline exceeded');
  try { app.exit(1); } catch {}
}, 15000);
