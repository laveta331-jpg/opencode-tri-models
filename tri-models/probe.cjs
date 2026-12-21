'use strict';
const {randomBytes}=require('node:crypto');
const fail=detail=>({pass:false,detail});
async function probe(url,key,id,kind,locale){
  const t=(zh,en)=>locale==='en'?en:zh;
  const target={label:id.split('/').pop()};
  const marker=randomBytes(4).toString('hex');
  const body={model:id,max_completion_tokens:512,messages:[{role:'user',content:`Reply with exactly ${marker} and nothing else.`}]};
  let fp;
  if(kind==='trace'){
    const lib=require('./fingerprint.cjs');
    if(!lib.available||!lib.supports(target))return {pass:null,detail:t('TraceOne Codex 库未收录该 ID 或资料不可用，未发请求','TraceOne data unavailable or model ID unsupported. No request sent.')};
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
  }else if(kind!=='basic')return fail(t('未知项目','Unknown check'));
  const start=Date.now();
  const signal=AbortSignal.timeout(kind==='trace'?90000:45000);
  try{
    const res=await fetch(url+'/chat/completions',{method:'POST',signal,redirect:'error',headers:{'Content-Type':'application/json',...(key?{Authorization:'Bearer '+key}:{})},body:JSON.stringify(body)});
    if(!res.ok){await res.body?.cancel();return fail(`HTTP ${res.status} · `+({401:t('认证失败','Authentication failed'),403:t('无权限','Access denied'),429:t('限流或额度不足','Rate limit or quota exceeded'),400:t('模型或参数不兼容','Incompatible model or parameters'),404:t('接口或模型未找到','Endpoint or model not found')}[res.status]||t('网关请求失败','Gateway request failed')));}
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
      if((size+=chunk.length)>1048576)return fail(t('响应过大','Response too large'));
      raw+=chunk;
      if(body.stream){const lines=raw.split('\n');raw=lines.pop();lines.forEach(event);}
    }
    if(body.stream){
      event(raw);
      return {pass:done&&content.trim()===marker,detail:`${t('首段','First chunk')} ${first||'—'} ms · ${count} ${t('段','chunks')} · ${done?t('已结束','Completed'):t('缺少 DONE','Missing DONE')} · ${content.trim()===marker?t('内容正确','Content matched'):t('内容不符','Unexpected content')}`};
    }
    const result=JSON.parse(raw), msg=result.choices?.[0]?.message;
    if(!msg)return fail(t('缺少标准回复字段','Missing standard response fields'));
    if(fp)return fp.check(msg.content,target,{locale});
    if(kind==='tools'){
      const fn=msg.tool_calls?.[0]?.function;
      const pass=fn?.name==='echo_test'&&JSON.parse(fn.arguments).value===marker;
      return {pass,detail:pass?t('工具名称与参数正确，未执行工具','Tool name and arguments matched. No tool was executed.'):t('未返回预期工具调用','Expected tool call missing')};
    }
    if(kind==='json'){
      const obj=JSON.parse(msg.content);
      const pass=obj?.value===marker&&Object.keys(obj).length===1;
      return {pass,detail:pass?t('JSON 格式与内容正确','Valid JSON and content'):t('JSON 字段或内容不符','Unexpected JSON fields or content')};
    }
    const pass=msg.content?.trim()===marker;
    const usage=result.usage;
    const tokens=Number.isSafeInteger(usage?.total_tokens)?usage.total_tokens:t('未报告','Not reported');
    return {pass,detail:`${pass?t('指令正确','Instruction followed'):t('指令不符','Instruction mismatch')} · ${t('返回型号','Reported model: ')}${!result.model?t('缺失','missing'):result.model===id?t('一致','matched'):t('不同（可能是别名）','different (possibly an alias)')} · ${t('用量','Usage:')} ${tokens} tokens`};
  }catch(e){return fail(signal.aborted?t('请求超时','Request timed out'):e instanceof SyntaxError?t('响应格式错误','Invalid response format'):t('网络或响应异常','Network or response error'));}
}
module.exports=probe;
