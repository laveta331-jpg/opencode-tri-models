const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {execFileSync}=require('node:child_process');
test('custom provider settings round trip in isolated profile',t=>{
  const home=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'tri-models-'));
  t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
  const file=path.join(home,'.config/opencode/opencode.json');
  fs.mkdirSync(path.dirname(file),{recursive:true});
  fs.writeFileSync(file,JSON.stringify({model:'custom/a',providers:{custom:{package:'@opencode/ai/providers/openai-compatible',settings:{baseURL:'https://example.org/v1',apiKey:'secret-test'},models:{a:{name:'A'}}}}}));
  function call(action,args={}){
    const out=execFileSync(process.execPath,['tri-models/config.js'],{env:{...process.env,USERPROFILE:home,HOME:home},input:JSON.stringify({action,...args}),encoding:'utf8'});
    assert(!out.includes('secret-test'));
    return JSON.parse(out);
  }
  const {revision}=call('load');
  assert(call('connect',{revision,url:'https://example.com/v1',key:''}).error);
  assert(call('delete',{revision,id:'a'}).error);
  const add=call('save',{revision,add:true,id:'b',name:'模型 B',context:'1050000',output:'128000',effort:'off, low, medium, high'});
  assert.equal(add.models[1].effort,'off / low / medium / high');
  assert(call('default',{revision,id:'b'}).error);
  const def=call('default',{revision:add.revision,id:'b'});
  assert.equal(def.defaultID,'custom/b');
  const del=call('delete',{revision:def.revision,id:'a'});
  assert.equal(del.models.length,1);
  assert.match(call('delete',{revision:del.revision,id:'b',locale:'en'}).error,/default model/);
  const edited=call('save',{revision:del.revision,id:'b',name:'模型 B',effort:'disabled',locale:'en'});
  assert.equal(edited.models[0].name,'模型 B');
  assert.equal(edited.models[0].effort,'disabled');
  assert.equal(call('load').models[0].effort,'禁用');
  assert.equal(JSON.parse(fs.readFileSync(file)).providers.custom.settings.apiKey,'secret-test');
});
