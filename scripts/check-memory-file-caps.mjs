import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const CORE_CAP_CHARS = 8_000;
const CORE_CAP_LINES = 200;
const TOPIC_CAP_CHARS = 20_000;

function checkFile(file, charCap, lineCap) {
  if (!fs.existsSync(file)) return [];
  const stat = fs.lstatSync(file);
  if (!stat.isFile() || stat.isSymbolicLink()) return [`${path.relative(process.cwd(), file)} must be a regular file`];
  const body = fs.readFileSync(file, 'utf8');
  const label = path.relative(process.cwd(), file).replace(/\\/g, '/');
  const lines = body.length === 0 ? 0 : body.replace(/\r\n/g, '\n').split('\n').length;
  const errors = [];
  if (body.length > charCap) errors.push(`${label} is ${body.length} chars; cap is ${charCap}`);
  if (lineCap != null && lines > lineCap) errors.push(`${label} is ${lines} lines; cap is ${lineCap}`);
  return errors;
}

function validate(root) {
  const apex = path.join(root, '.apex');
  const errors = checkFile(path.join(apex, 'MEMORY.md'), CORE_CAP_CHARS, CORE_CAP_LINES);
  const topicDir = path.join(apex, 'memory');
  if (!fs.existsSync(topicDir)) return errors;
  const dirStat = fs.lstatSync(topicDir);
  if (!dirStat.isDirectory() || dirStat.isSymbolicLink()) return [...errors, '.apex/memory must be a regular directory'];
  for (const name of fs.readdirSync(topicDir).filter((entry) => entry.endsWith('.md')).sort()) {
    errors.push(...checkFile(path.join(topicDir, name), TOPIC_CAP_CHARS));
  }
  return errors;
}

if (process.argv.includes('--probe-red')) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-memory-caps-'));
  try {
    fs.mkdirSync(path.join(tmp, '.apex'), { recursive: true });
    fs.writeFileSync(path.join(tmp, '.apex', 'MEMORY.md'), 'x'.repeat(CORE_CAP_CHARS + 1));
    const errors = validate(tmp);
    if (errors.length === 0) {
      console.error('FAIL: oversize mutation escaped the cap guard');
      process.exitCode = 2;
    } else {
      console.error('RED (expected): ' + errors[0]);
      process.exitCode = 1;
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
} else {
  const errors = validate(process.cwd());
  if (errors.length) {
    for (const error of errors) console.error('FAIL: ' + error);
    process.exitCode = 1;
  } else {
    console.log('PASS: workspace MEMORY.md and existing topic files are within their caps');
  }
}
