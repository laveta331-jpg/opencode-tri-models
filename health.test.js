const test=require('node:test');
const assert=require('node:assert/strict');
const http=require('node:http');
const probe=require('./tri-models/probe.cjs');
test('health action opens dialog without paid requests',()=>{
  const ctx={GetService:()=>({}),CreateSignal:()=>({Version(){}})};
  const ui=new Proxy({},{get:()=> (props,children)=>({props,children})});
  const view={Handler:f=>f};
  const health=require('./tri-models/health')(ctx,ui,()=>({models:[{id:'gpt-6.3-astra'}]}));
  assert.match(JSON.stringify(health.render(view)),/开始体检/);
});
test('local chat, stream, tools, JSON and skipped trace',async t=>{
  let calls=0;
  const server=http.createServer(async(req,res)=>{
    calls++;
    let raw='';for await(const chunk of req)raw+=chunk;
    const body=JSON.parse(raw);
    const value=body.messages[0].content.match(/[a-f0-9]{8}/)[0];
    if(body.stream)return res.end(`data: ${JSON.stringify({choices:[{delta:{content:value}}]})}\n\ndata: [DONE]\n\n`);
    const message=body.tools?{tool_calls:[{function:{name:'echo_test',arguments:JSON.stringify({value})}}]}:{content:body.response_format?JSON.stringify({value}):value};
    res.end(JSON.stringify({choices:[{message}],model:body.model,usage:{total_tokens:12}}));
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>server.close());
  for(const locale of ['zh','en'])for(const k of ['basic','stream','tools','json','trace']){
    const result=await probe(`http://127.0.0.1:${server.address().port}/v1`,'fake','test',k,locale);
    assert.equal(result.pass,k==='trace'?null:true);
    if(locale==='en')assert.doesNotMatch(result.detail,/[一-龥]/);
  }
  assert.equal(calls,8);
});
