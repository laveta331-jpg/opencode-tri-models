'use strict';
const {randomBytes}=require('node:crypto');
const fail=detail=>({pass:false,detail});
async function probe(url,key,id,kind){
  const target={label:id.split('/').pop()};
  const marker=randomBytes(4).toString('hex');
  const body={model:id,max_completion_tokens:512,messages:[{role:'user',content:`Reply with exactly ${marker} and nothing else.`}]};
  let fp;
  if(kind==='trace'){
    const lib=require('./fingerprint.cjs');
    if(!lib.available||!lib.supports(target))return {pass:null,detail:'TraceOne Codex 库未收录该 ID 或资料不可用，未发请求'};
    fp=lib.make()[0];
    body.messages[0].content=fp.prompt;
    body.reasoning_effort='low'; body.max_completion_tokens=2048;
  }else if(kind==='stream'){
    body.stream=true;
  }else if(kind==='tools'){
    body.messages[0].content=`Call echo_test with value ${marker}.`;
    body.tools=[{type:'function',function:{name:'echo_test',parameters:{type:'object',properties:{value:{type:'string'}},required:['value']}}}];
    body.tool_choice={type:'function',function:{name:'echo_test'}};
  }else if(kind==='json'){
    body.messages[0].content=`Return a JSON object with only one key value set to the string ${marker}.`;
    body.response_format={type:'json_object'};
  }else if(kind!=='basic')return fail('未知项目');
  const start=Date.now();
  const signal=AbortSignal.timeout(kind==='trace'?90000:45000);
  try{
    const res=await fetch(url+'/chat/completions',{method:'POST',signal,redirect:'error',headers:{'Content-Type':'application/json',...(key?{Authorization:'Bearer '+key}:{})},body:JSON.stringify(body)});
    if(!res.ok){await res.body?.cancel();return fail(`HTTP ${res.status} · `+({401:'认证失败',403:'无权限',429:'限流或额度不足',400:'模型或参数不兼容',404:'接口或模型未找到'}[res.status]||'网关请求失败'));}
    let raw='',first=0,content='',done=false,count=0;
    function event(line){
      if(!line.startsWith('data:'))return;
      const data=line.slice(5).trim();
      if(data==='[DONE]'){done=true;return;}
      if(!data)return;
      const delta=JSON.parse(data).choices?.[0]?.delta?.content;
      if(delta){first||=Date.now()-start;content+=delta;count++;}
    }
    let size=0;
    for await(const chunk of res.body.pipeThrough(new TextDecoderStream())){
      if((size+=chunk.length)>1048576)return fail('响应过大');
      raw+=chunk;
      if(body.stream){const lines=raw.split('\n');raw=lines.pop();lines.forEach(event);}
    }
    if(body.stream){
      event(raw);
      return {pass:done&&content.trim()===marker,detail:`首段 ${first||'—'} ms · ${count} 段 · ${done?'已结束':'缺少 DONE'} · ${content.trim()===marker?'内容正确':'内容不符'}`};
    }
    const result=JSON.parse(raw), msg=result.choices?.[0]?.message;
    if(!msg)return fail('缺少标准回复字段');
    if(fp)return fp.check(msg.content,target);
    if(kind==='tools'){
      const fn=msg.tool_calls?.[0]?.function;
      const pass=fn?.name==='echo_test'&&JSON.parse(fn.arguments).value===marker;
      return {pass,detail:pass?'工具名称与参数正确，未执行工具':'未返回预期工具调用'};
    }
    if(kind==='json'){
      const obj=JSON.parse(msg.content);
      const pass=obj?.value===marker&&Object.keys(obj).length===1;
      return {pass,detail:pass?'JSON 格式与内容正确':'JSON 字段或内容不符'};
    }
    const pass=msg.content?.trim()===marker;
    const usage=result.usage;
    const tokens=Number.isSafeInteger(usage?.total_tokens)?usage.total_tokens:'未报告';
    return {pass,detail:`${pass?'指令正确':'指令不符'} · 返回型号${!result.model?'缺失':result.model===id?'一致':'不同（可能是别名）'} · 用量 ${tokens} tokens`};
  }catch(e){return fail(signal.aborted?'请求超时':e instanceof SyntaxError?'响应格式错误':'网络或响应异常');}
}
module.exports=probe;
