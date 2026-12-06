                                                                 
                                                                          
                                                                               
                                                                                 
import { PNG } from 'pngjs';
import pngToIco from 'png-to-ico';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');
const buildDir = path.join(root, 'build');
if (!fs.existsSync(buildDir)) fs.mkdirSync(buildDir, { recursive: true });

const srcPath = path.join(root, 'brand', 'logo-512.png');
if (!fs.existsSync(srcPath)) {
  console.error('Missing', srcPath, '- run: electron scripts/render-svg.cjs brand/logo.svg brand/logo-512.png 512');
  process.exit(1);
}
const src = PNG.sync.read(fs.readFileSync(srcPath));

function downscale(size) {
  const out = new PNG({ width: size, height: size });
  const rx = src.width / size;
  const ry = src.height / size;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const sx0 = Math.floor(x * rx);
      const sy0 = Math.floor(y * ry);
      const sx1 = Math.max(sx0 + 1, Math.floor((x + 1) * rx));
      const sy1 = Math.max(sy0 + 1, Math.floor((y + 1) * ry));
      let r = 0, g = 0, b = 0, a = 0, n = 0;
      for (let sy = sy0; sy < sy1; sy++) {
        for (let sx = sx0; sx < sx1; sx++) {
          const i = (src.width * sy + sx) << 2;
          r += src.data[i];
          g += src.data[i + 1];
          b += src.data[i + 2];
          a += src.data[i + 3];
          n++;
        }
      }
      const di = (size * y + x) << 2;
      out.data[di] = Math.round(r / n);
      out.data[di + 1] = Math.round(g / n);
      out.data[di + 2] = Math.round(b / n);
      out.data[di + 3] = Math.round(a / n);
    }
  }
  return out;
}

const png256 = downscale(256);
const outPng = path.join(buildDir, 'icon.png');
fs.writeFileSync(outPng, PNG.sync.write(png256));
console.log('Wrote', outPng, '256x256 PNG (Apex)');

const sizes = [16, 24, 32, 48, 64, 128, 256];
const buffers = sizes.map((s) => PNG.sync.write(downscale(s)));
const ico = await pngToIco(buffers);
const outIco = path.join(buildDir, 'icon.ico');
fs.writeFileSync(outIco, ico);
console.log('Wrote', outIco, 'multi-size ICO (Apex)');
