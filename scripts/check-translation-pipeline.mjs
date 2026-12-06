#!/usr/bin/env node
                                                                               
                                                                               

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtempSync, rmSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const entry = path.join(root, 'src', 'lib', 'translation.ts');
const temp = mkdtempSync(path.join(tmpdir(), 'apex-translation-guard-'));
const fixtureMutation = process.env.APEX_GUARD_FIXTURE_MUTATION || '';

async function loadProductionModule() {
  const outfile = path.join(temp, 'translation.mjs');
  const options = {
    outfile,
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'node22',
    logLevel: 'silent',
  };
  if (fixtureMutation) {
    let source = fs.readFileSync(entry, 'utf8').replace(/\r\n/g, '\n');
    if (fixtureMutation === 'drop-translation-original-preservation') {
      const before = "'Always preserve the original user text in your interpretation; do not drop names, code, paths, commands, quoted text, or identifiers.',";
      const mutated = source.replace(before, "'Summarize the translated text.',");
      if (mutated === source) throw new Error('fixture setup failed: preservation policy not found');
      source = mutated;
    } else {
      throw new Error(`unknown APEX_GUARD_FIXTURE_MUTATION: ${fixtureMutation}`);
    }
    options.stdin = { contents: source, resolveDir: path.dirname(entry), sourcefile: entry, loader: 'ts' };
  } else {
    options.entryPoints = [entry];
  }
  await build(options);
  return import(`${pathToFileURL(outfile).href}?t=${Date.now()}`);
}

try {
  const translation = await loadProductionModule();
  const {
    DEFAULT_TRANSLATION_SETTINGS,
    detectLikelyNonEnglish,
    languageLabel,
    normalizeTranslationSettings,
    translationBadge,
    translationSystemPrompt,
  } = translation;

  assert.deepEqual(normalizeTranslationSettings(null), DEFAULT_TRANSLATION_SETTINGS, 'null settings must normalize to safe defaults');
  assert.deepEqual(normalizeTranslationSettings({
    translationAutoDetect: true,
    translationTargetLanguage: '  fr  ',
    translationReplyLanguage: 'target',
  }), {
    translationAutoDetect: true,
    translationTargetLanguage: 'fr',
    translationReplyLanguage: 'target',
  }, 'persisted translation settings must normalize without losing valid choices');
  assert.equal(normalizeTranslationSettings({ displayLanguage: 'de' }).translationTargetLanguage, 'de', 'legacy display language must migrate into the target language');
  assert.equal(normalizeTranslationSettings({ translationReplyLanguage: 'invalid' }).translationReplyLanguage, 'match-user', 'invalid reply modes must fail back to match-user');

  assert.equal(detectLikelyNonEnglish('hello, can you review this code?'), false, 'plain English must not trigger translation');
  assert.equal(detectLikelyNonEnglish('1'), false, 'short non-language input must not trigger translation');
  assert.equal(detectLikelyNonEnglish('hola, gracias por la ayuda'), true, 'Spanish marker words must trigger translation');
  assert.equal(detectLikelyNonEnglish('こんにちは、世界'), true, 'non-Latin scripts must trigger translation');

  const disabled = { ...DEFAULT_TRANSLATION_SETTINGS, translationAutoDetect: false };
  const enabled = { ...DEFAULT_TRANSLATION_SETTINGS, translationAutoDetect: true, translationTargetLanguage: 'fr' };
  assert.equal(translationBadge(disabled, 'hola gracias'), null, 'disabled auto-translation must have no badge');
  assert.equal(translationBadge(enabled, 'plain English input'), 'Auto-translate on', 'enabled English input must show the passive badge');
  assert.equal(translationBadge(enabled, 'hola gracias'), 'Translate to French', 'detected foreign input must name the target language');
  assert.equal(languageLabel('custom-locale'), 'custom-locale', 'unknown locale ids must remain truthful instead of inventing a label');

  assert.equal(translationSystemPrompt('plain English input', enabled), undefined, 'English input must not inject a translation prompt');
  const targetPrompt = translationSystemPrompt('hola, gracias por la ayuda', {
    ...enabled,
    translationReplyLanguage: 'target',
  });
  assert.match(targetPrompt || '', /translate non-English user input into French/i, 'prompt must translate reasoning into the configured target');
  assert.match(targetPrompt || '', /Always preserve the original user text/i, 'prompt must preserve names, code, paths, commands, and identifiers');
  assert.match(targetPrompt || '', /Respond in French\./, 'target reply mode must answer in the configured language');
  const matchPrompt = translationSystemPrompt('hola, gracias por la ayuda', enabled);
  assert.match(matchPrompt || '', /Respond in the same language the user used/, 'match-user mode must preserve the user reply language');

                                                                          
  const pkg = fs.readFileSync(path.join(root, 'package.json'), 'utf8');
  assert.match(pkg, /"check:translation-pipeline"\s*:\s*"node scripts\/check-translation-pipeline\.mjs"/, 'package.json must register check:translation-pipeline');

  console.log('check-translation-pipeline: OK (real normalization, detection, badge, and prompt policy executed)');
} finally {
  rmSync(temp, { recursive: true, force: true });
}
