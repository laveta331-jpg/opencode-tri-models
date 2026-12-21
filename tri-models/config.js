'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const file = path.join(os.homedir(), '.config','opencode','opencode.json');
const read = () => fs.readFileSync(file, 'utf8');
const hash = text => crypto.createHash('sha256').update(text).digest('hex');
class Feedback extends Error {}
function check(ok, message) { if (!ok) throw new Feedback(message); }
const validID = id => typeof id === 'string' && /^[\p{L}\p{N}_.:@+-][\p{L}\p{N}_.:@+\/-]{0,199}$/u.test(id) && !(id in Object.prototype);
function baseURL(value) {
  let url;
  try { url = new URL(value); } catch {}
  check(url && ['http:','https:'].includes(url.protocol) && !url.username && !url.password && !/[?#{}\\\s]/.test(value),'请填写完整 HTTP(S) 地址，不含密码、查询参数或片段');
  return url.href.replace(/\/+$/,'');
}
function summary(id, m, locale) {
  const r = m.capabilities?.reasoning;
  return {id,name:m.name || id,context:m.limit?.context,output:m.limit?.output,
    effort:r?.supported === false ? (locale==='en'?'disabled':'禁用') : [...(r?.toggle?['off']:[]),...(r?.effort||[])].join(' / ')};
}
async function discover(url,key) {
  check(!key?.startsWith('{'),'发现模型时请手动输入密钥，暂不解析密钥引用');
  const response = await fetch(url+'/models',{headers:key?{Authorization:'Bearer '+key}:{},redirect:'error',signal:AbortSignal.timeout(12000)}).catch(()=>null);
  check(response,'无法连接，请检查地址、网络及证书（不跟随重定向）');
  check(response.ok,`发现失败：HTTP ${response.status}，请检查 API Key 和地址`);
  let body='';
  for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
    body+=chunk;
    check(body.length<4000000,'模型列表过大');
  }
  const data = JSON.parse(body).data;
  check(Array.isArray(data),'响应缺少 OpenAI 格式的 data 数组');
  return [...new Set(data.map(m=>m?.id).filter(validID))].sort();
}
function edit(model,req) {
  check(req.name && req.name.length<=150 && !/[{}\r\n]/.test(req.name),'请输入有效显示名称');
  model.name=req.name;
  for (const field of ['context','output']) {
    const value=req[field];
    if (!value) { if(model.limit) delete model.limit[field]; continue; }
    check(/^\d+$/.test(value) && Number.isSafeInteger(+value) && +value>0,'上下文及最大输出需填正整数或留空');
    (model.limit??={})[field]=+value;
  }
  check(!req.context || !req.output || +req.context>=+req.output,'最大输出不能超过上下文');
  if(req.effort!==summary(req.id,model,req.locale).effort) {
    const caps=model.capabilities??={};
    if(!req.effort) delete caps.reasoning;
    else if(req.effort==='禁用'||/^disabled$/i.test(req.effort)) caps.reasoning={supported:false};
    else {
      const levels=[...new Set(req.effort.toLowerCase().split(/[,，\s/]+/).filter(Boolean))];
      check(levels.length && levels.every(v=>/^[a-z][a-z0-9_-]{0,30}$/.test(v)),'推理档位请用英文名称，以逗号分隔');
      const effort=levels.filter(v=>!['off','none'].includes(v));
      caps.reasoning={...caps.reasoning,supported:true,toggle:effort.length!==levels.length,effort};
    }
  }
}
async function run(req) {
  const raw=read(), cfg=JSON.parse(raw.replace(/^\uFEFF/,''));
  const provider=cfg.providers?.custom;
  check(provider?.package==='@opencode/ai/providers/openai-compatible','未找到全局 custom OpenAI 兼容供应商');
  const settings=provider.settings??={}, models=provider.models??={};
  const current=()=>({revision:hash(raw),url:settings.baseURL,hasKey:!!settings.apiKey,
    defaultID:typeof cfg.model==='string'?cfg.model.split('#')[0]:'',models:Object.entries(models).map(([id,m])=>summary(id,m,req.locale))});
  if(req.action==='load') return current();
  check(req.revision===hash(raw),'配置已被修改，请刷新后重试');
  if(req.action==='probe') {
    check(validID(req.id)&&Object.hasOwn(models,req.id),'请重新选择已配置的模型');
    check(!settings.apiKey?.startsWith('{'),'体检暂不支持密钥引用');
    return require('./probe.cjs')(baseURL(settings.baseURL),settings.apiKey,req.id,req.kind,req.locale);
  }
  if(['discover','connect'].includes(req.action)) {
    const url=baseURL(req.url);
    const same=!settings.baseURL || url===baseURL(settings.baseURL);
    check(!req.key || /^[!-~]+$/.test(req.key) && !/[{}]/.test(req.key),'API Key 格式无效');
    const key=req.key || (same?settings.apiKey:undefined);
    if(req.action==='discover') return {ids:await discover(url,key)};
    check(same || !settings.apiKey || req.key,'地址已更改，请重新输入 API Key 以保护原密钥');
    settings.baseURL=url;
    if(req.key) settings.apiKey=key;
  } else {
    const id=req.id;
    check(validID(id),'模型 ID 无效');
    const exists=Object.hasOwn(models,id);
    const ref='custom/'+id;
    if(req.action==='save') {
      check(req.add?!exists:exists,'模型已存在或不存在，请刷新');
      edit(models[id]??={},req);
    } else if(req.action==='default' && exists) cfg.model=ref;
    else if(req.action==='delete' && exists) {
      check(current().defaultID!==ref,'请先更换默认模型');
      delete models[id];
    } else throw new Feedback('无效操作');
  }
  const tmp=file+'.'+crypto.randomUUID()+'.tmp';
  try {
    fs.writeFileSync(tmp,JSON.stringify(cfg,null,2)+'\n',{flag:'wx',mode:0o600});
    check(read()===raw,'配置发生变化，请刷新后重试');
    fs.renameSync(tmp,file);
  } finally { fs.rmSync(tmp,{force:true}); }
  return run({action:'load',locale:req.locale});
}
const errors={
  '请填写完整 HTTP(S) 地址，不含密码、查询参数或片段':'Enter a full HTTP(S) URL without credentials, query parameters or fragments.',
  '发现模型时请手动输入密钥，暂不解析密钥引用':'Enter an API key manually. Discovery cannot resolve key references.',
  '无法连接，请检查地址、网络及证书（不跟随重定向）':'Check the URL, network and certificate. Redirects are blocked.',
  '模型列表过大':'The model list is too large.',
  '响应缺少 OpenAI 格式的 data 数组':'The response is missing the OpenAI-compatible data array.',
  '请输入有效显示名称':'Enter a valid display name.',
  '上下文及最大输出需填正整数或留空':'Use positive integers for context and max output, or leave them blank.',
  '最大输出不能超过上下文':'Max output cannot exceed the context length.',
  '推理档位请用英文名称，以逗号分隔':'Enter reasoning levels in English, separated by commas.',
  '未找到全局 custom OpenAI 兼容供应商':'Configure the global OpenAI-compatible provider named custom first.',
  '配置已被修改，请刷新后重试':'Settings changed. Refresh and retry.',
  '配置发生变化，请刷新后重试':'Settings changed. Refresh and retry.',
  '请重新选择已配置的模型':'Select a configured model again.',
  '体检暂不支持密钥引用':'Health checks cannot resolve key references.',
  'API Key 格式无效':'Invalid API key format.',
  '地址已更改，请重新输入 API Key 以保护原密钥':'The URL changed. Re-enter the API key for this gateway.',
  '模型 ID 无效':'Invalid model ID.',
  '模型已存在或不存在，请刷新':'The model already exists or was removed. Refresh the list.',
  '请先更换默认模型':'Choose a different default model first.',
  '无效操作':'Invalid action.'
};
function feedback(e,locale){
  const message=e instanceof Feedback?e.message:'操作失败，请检查配置文件和接口返回的 JSON 格式';
  if(locale!=='en')return message;
  const status=message.match(/^发现失败：HTTP (\d+)/);
  if(status)return `Discovery failed (HTTP ${status[1]}). Check the API key and URL.`;
  return errors[message]||'Check the configuration file and the JSON response from the gateway.';
}
function main() {
  let req;
  Promise.resolve().then(()=>{req=JSON.parse(fs.readFileSync(0,'utf8'));return run(req);})
    .catch(e=>({error:feedback(e,req?.locale)}))
    .then(result=>process.stdout.write(JSON.stringify(result)));
}
if(require.main===module)main();
module.exports={run,main};
