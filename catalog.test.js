const test=require('node:test');
const assert=require('node:assert/strict');
const {createCatalogStore}=require('./tri-models/catalog/store.js');
const {officialFor}=require('./tri-models/catalog/match.js');
const rank=require('./tri-models/rank.js');
const fs=require('node:fs');
const vm=require('node:vm');
test('Google HTML tables with Markdown cells and mixed header rows',()=>{
  const {parseGoogleIndex,parseGoogleSpec}=require('./tri-models/catalog/google-current.js');
  const table=(a,b,c,d)=>`<table><thead><tr><th>${a}</th><th>${b}</th></tr></thead><tbody><tr><th>${c}</th><th>${d}</th></tr>`;
  assert.deepEqual(parseGoogleIndex(table('Model','Endpoint','[Example](/docs/models/example)','`example`')+'</tbody></table>'),[{id:'example',slug:'example'}]);
  const spec=table('Property','Description','Model code','`example`')+'<tr><td>Capabilities</td><td>[**Function calling**](/docs/tools)\n\nsupported\n[**Thinking**](/docs/thinking)\nnot-supported</td></tr></tbody></table>';
  assert.deepEqual(parseGoogleSpec(spec,'example'),{tools:true,reasoning:false});
  assert.deepEqual(parseGoogleSpec(spec,'other'),{});
});

test('weekly sync, interval adjustment and failure retention',async()=>{
  let now=12345, calls=0;
  const store=createCatalogStore([{id:'sample',load:async()=>{
    if(calls++) throw Error('offline');
    return [{id:'a',maxTokens:10}];
  }}],{},async()=>{},()=>now);
  await store.tick();
  now+=86400000;
  await store.tick();
  assert.equal(calls,1);
  await store.interval(1);
  await store.tick();
  assert.equal(calls,2);
  assert.equal(store.snapshot().reports.sample.ok,false);
  assert.equal(officialFor(store.snapshot(),'a').maxTokens,10);
});
test('priority and version matching',()=>{
  const reports={openai:{models:[{id:'a',contextWindow:20,reasoningEfforts:{low:'low'}}]},'openai-current':{models:[{id:'a',contextWindow:50}]}};
  const m=officialFor({reports},'a');
  assert.equal(m.contextWindow,50);
  assert.equal(m.reasoningEfforts.low,'low');
  assert.equal(rank('vendor/a-2026-12-01','a'),2);
  assert.equal(rank('a-2026-12-01','a-2026-11-30'),0);
});
for(const locale of ['zh-CN','en-US'])test(`settings and non-destructive matching: ${locale}`,async()=>{
  const en=locale==='en-US';
  const pages={},tasks=[],fields=[];
  const ui=new Proxy({},{get:(_,k)=>(props,children)=>({k,props,children})});
  const library={rows:[],days:7,models:[{id:'a',context:200,output:30,effort:'low'}]};
  const models=[{id:'a',context:190},...Array.from({length:32},(_,i)=>({id:'m'+i}))];
  const ctx={GetService:()=>({Locale:()=>locale,RunAsync:async({stdin})=>({ok:true,stdout:JSON.stringify(JSON.parse(stdin).action==='status'?library:{models})})}),
    AddSettingsPage:p=>pages[p.id]=p,AddCommand(){},CreateSignal:()=>({Version(){},Fire(){}}),
    CreateEditor:(v)=>{const field={Changed:{Connect(){}},Text:()=>v,SetText:x=>{v=x;}};fields.push(field);return field;}};
  const module={};
  vm.runInNewContext(fs.readFileSync('./tri-models/init.js','utf8'),{module,require:id=>id==='@opencode/ui'?ui:id==='@opencode/plugin'?{defineWindow:x=>x}:require('./tri-models/'+id),task:{spawn:f=>tasks.push(f()),delay(){}}});
  module.exports(ctx);
  await Promise.all(tasks);
  const view={Handler:fn=>fn};
  assert.deepEqual(Object.keys(pages),['models']);
  const tab=value=>pages.models.render(view).children[0].props.onChange({value});
  assert.equal(pages.models.title,en?'Model Management':'模型管理');
  function screen(){const s=JSON.stringify(pages.models.render(view));if(en)assert.doesNotMatch(s,/[一-龥]/);return s;}
  tab('health');assert.match(screen(),en?/Start checks/:/开始体检/);
  tab('library');assert.match(screen(),en?/Sync now/:/立即同步/);
  tab('models');
  function click(name){
    const find=node=>node.props.text===name?node:node.children?.map?.(find).find(Boolean);
    find(pages.models.render(view)).props.onPress();
  }
  click(en?'Edit':'编辑参数');screen();click(en?'Autofill':'一键补齐');screen();
  assert.deepEqual(fields.slice(4,7).map(f=>f.Text()),['190','30','low']);
  const count=()=>screen().split(en?'Edit':'编辑参数').length-1;
  click(en?'Collapse':'收起');assert.equal(count(),20);
  click(en?'Next':'下一页');assert.equal(count(),13);
  click(en?'Previous':'上一页');assert.equal(count(),20);
});
