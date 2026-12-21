const test=require('node:test');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {execFileSync}=require('node:child_process');
const assert=require('node:assert/strict');
test('GUI helper commands run in a clean home with spaces',t=>{
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'tri test '));
  t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
  const root=path.join(home,'.config/opencode');
  for(const file of fs.readdirSync('tri-models',{recursive:true})){
    const src=path.join('tri-models',file);
    if(!fs.statSync(src).isFile())continue;
    const dest=path.join(root,'plugins',src);
    fs.mkdirSync(path.dirname(dest),{recursive:true});
    fs.writeFileSync(dest,fs.readFileSync(src));
  }
  fs.writeFileSync(path.join(root,'opencode.json'),JSON.stringify({providers:{custom:{package:'@opencode/ai/providers/openai-compatible',models:{}}}}));
  const scripts=['init.js','health.js'].flatMap(file=>Array.from(fs.readFileSync('tri-models/'+file,'utf8').matchAll(/args:\['-e',"([^"]+)"\]/g),m=>m[1]));
  assert.equal(scripts.length,3);
  for(const script of scripts){
    const result=JSON.parse(execFileSync(process.execPath,['-e',script],{env:{...process.env,USERPROFILE:home,HOME:home},input:JSON.stringify({locale:'en',action:script.startsWith('import')?'status':'load'})}));
    assert.doesNotMatch(JSON.stringify(result),/[一-龥]/);
    assert.ok(Array.isArray(result.models));
  }
});
