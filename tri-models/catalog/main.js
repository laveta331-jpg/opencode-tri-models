import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {sources} from './official-sources.js';
import {googleCurrentSource} from './google-current.js';
import {openaiCurrentSource} from './openai-current.js';
import {deepseekSource} from './deepseek-source.js';
import {createCatalogStore} from './store.js';
import {officialFor} from './match.js';

const vendors=[googleCurrentSource,openaiCurrentSource,deepseekSource,...sources];
const dir=path.join(os.homedir(),'.tri-opencode');
const file=path.join(dir,'model-library.json');
const lock=file+'.lock';
const read=f=>JSON.parse(fs.readFileSync(f,'utf8'));
fs.mkdirSync(dir,{recursive:true});
function write(state){
  const tmp=file+'.'+process.pid;
  fs.writeFileSync(tmp,JSON.stringify(state),{mode:0o600});
  fs.renameSync(tmp,file);
}
const names={'deepseek':'DeepSeek · Model specifications','google-current':'Google · Gemini API catalog','openai-current':'OpenAI · Model index'};
function describe(state,en){
  const rows=state.sources.map(({id,label})=>{
    const report=state.reports[id]||{};
    const reason=String(report.error||'未取得有效资料').slice(0,100);
    return {id,label:en?names[id]||label:label,ok:report.ok,success:report.success,baseline:report.baseline,
      error:report.ok===false?(en?reason.replace('官网表格结构已变化','Unexpected table format').replace('文档过大','Document too large').replace('无法识别官方索引','Unrecognized model index').replace('响应过大','Response too large').replace('连接失败','Connection failed').replace('未取得有效资料','No valid data'):reason):'',
      incomplete:(report.models||[]).filter(m=>m.detailsUnavailable).length,
      ids:(report.models||[]).map(m=>m.id)};
  });
  const models=[...new Set(rows.flatMap(s=>s.ids))].map(id=>{
    const m=officialFor(state,id);
    return {id,context:m.contextWindow,output:m.maxTokens,effort:m.reasoning===false?(en?'disabled':'禁用'):Object.keys(m.reasoningEfforts||{}).join(' / '),image:m.image,tools:m.tools,video:m.video};
  });
  const local=t=>t?new Date(t).toLocaleString(en?'en-GB':'zh-CN',{hour12:false}):(en?'Never synced':'尚未同步');
  return {days:state.intervalDays,last:state.lastRun,next:state.nextRun,lastText:local(state.lastRun),nextText:local(state.nextRun),rows,models};
}
async function main({action,days,locale}){
  const en=locale==='en';
  if(action==='status' && fs.existsSync(file)) return describe(createCatalogStore(vendors,read(file),write).snapshot(),en);
  if(fs.existsSync(lock) && Date.now()-fs.statSync(lock).mtimeMs>120000) fs.rmSync(lock,{force:true});
  try { fs.writeFileSync(lock,'',{flag:'wx'}); }
  catch {return {error:en?'Another window is syncing. Refresh shortly.':'其他窗口正在更新，请稍后刷新'};}
  try {
    const initial=fs.existsSync(file)?read(file):{};
    const store=createCatalogStore(vendors,initial,write);
    if(!fs.existsSync(file)) write(initial);
    if(action==='sync') await store.sync();
    if(action==='tick') await store.tick();
    if(action==='interval') await store.interval(days);
    return describe(store.snapshot(),en);
  } finally {fs.rmSync(lock,{force:true});}
}
main(read(0)).then(data=>process.stdout.write(JSON.stringify(data))).catch(()=>{process.exitCode=1;});
