'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const root = path.join(__dirname, 'vendor', 'traceone');
const manifestSha = '120cdd8a448d7383a8dce48a50b8793a257ae33047c5dcf13351b4043fdd7961';

function verified(file, hash) {
  const bytes = fs.readFileSync(path.join(root, file.replace('pairs48-v1.json','pairs48-v1.dat')));
  if (createHash('sha256').update(bytes).digest('hex') !== hash) throw Error('TRACEONE_INTEGRITY');
  return bytes.toString('utf8');
}

// No URL loader, no remote fallback. Check the release and the four runtime
// artifacts before exposing the paid probe. Never load the test corpus here.
function initialize() {
  const { freeze } = JSON.parse(verified('config/release-astra63-v1.json', manifestSha));
  const read = file => verified(file, freeze.sha[file]);
  const prompt = read('prompts/identity-pairs48-v1.txt');
  const catalog = JSON.parse(read('dist/data/pairs48-v1.json'));
  const extension = JSON.parse(read('dist/data/astra63-v1.json'));
  read('dist/pairs48.js');
  const { preparePairs48, identifyCodex } = require('./vendor/traceone/dist/pairs48.js');
  let prepared;
  return {
    prompt, routes: new Set(freeze.routes),
    identify(text) {
      return identifyCodex(text, prepared ??= preparePairs48(catalog), extension);
    },
  };
}

let profile;
try { profile = initialize(); } catch { profile = null; }

const related = new Set(['gpt-6-astra', 'gpt-6.1-sol', 'gpt-6.1-terra']);
function route(model) {
  const label = typeof model?.label === 'string' ? model.label.trim().toLowerCase().replace(/[ _]+/g, '-') : '';
  return profile?.routes.has(label) ? label : null;
}
const supports = model => !!route(model);

async function check(text, model, _context, result) {
  const target = route(model);
  const en = _context?.locale === 'en';
  const note = en ? 'Reference: Codex Low. Gateway and reasoning settings can affect results. This does not prove model substitution or degradation.' : '参考环境为 Codex Low；' + (result?.effortApplied === false ? '本次未指定 Low；' : '') +
    '网关和推理设置可影响行为，不能据此认定换模或降智。';
  const describe = reason => reason+(en?'. ':'。')+note;
  const unknown = reason => ({ pass: null, verdict: 'unknown', detail: describe(reason) });
  if (!profile) return unknown(en?'Fingerprint data unavailable':'指纹库不可用');
  if (!target) return unknown(en?'Declared model outside the reference set':'声明型号未收录，不做跨库判断');
  if (typeof text !== 'string' || !text.trim() || text.length > 16384) return unknown(en?'Response empty or too long':'回答为空或过长，无法预测');
  // Only the response, never the declared model, enters the frozen scorer.
  const { label, used, valid } = profile.identify(text);
  if (!label) return unknown(en?(used?'Below recognition threshold':'No usable answers'):(used ? '指纹未达到识别阈值' : '未解析出可用的指纹回答'));
  const info = en?`Predicted ${label}, declared ${target}; valid answers: ${used}/48${valid?'':' (incomplete format)'}`:`预测 ${label}，声明 ${target}；有效数字 ${used}/48${valid ? '' : '（格式不完整）'}`;
  const pass = label === target;
  if (!pass && related.has(label) && related.has(target)) return unknown(info+(en?'; similar models overlap':'；近邻型号有重叠，无法判断'));
  return { pass, verdict: pass ? 'matched' : 'mismatch', detail: describe(info) };
}

function make(_seed) {
  if (!profile) throw Error('TRACEONE_UNAVAILABLE');
  return [{ id: 'codex-astra63-v1', dimension: '模型指纹', prompt: profile.prompt,
    expected: 'TraceOne 48 对行为指纹与声明型号一致', reasoningEffort: 'low', check }];
}

module.exports = { available: !!profile, supports, make };
