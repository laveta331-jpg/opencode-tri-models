module.exports=function(ctx,ui,config){
  const t=require('./language.js')(ctx);
  const process=ctx.GetService('Process');
  const signal=ctx.CreateSignal();
  const labels={basic:t('连通与指令','Connectivity and instructions'),stream:t('流式输出','Streaming'),tools:t('工具调用','Tool calls'),json:t('JSON 格式','JSON format'),trace:t('行为指纹','Behavioral fingerprint')};
  const suites=[[t('快速检查','Quick check'),['basic']],[t('接口体检','API checks'),['basic','stream','tools','json']],['TraceOne',['trace']],[t('综合体检','Full check'),Object.keys(labels)]];
  let selected='',mode=1,results=[],running=false,current='',stop=false;
  function reconcile(){
    if(running)return;
    const data=config();
    if(!data?.models.some(m=>m.id===selected)){
      selected=data?.models.find(m=>'custom/'+m.id===data.defaultID)?.id||data?.models[0]?.id||'';
      results=[];
    }
  }
  function start(){
    if(running||!selected)return;
    const revision=config().revision;
    const id=selected;
    results=[];running=true;stop=false;signal.Fire();
    task.spawn(async()=>{
      try{
        for(const kind of suites[mode][1]){
          if(stop)break;
          current=kind;signal.Fire();
          const begin=Date.now();
          const res=await process.RunAsync({program:'node',
            args:['-e',"require(require('node:path').join(require('node:os').homedir(),'.config/opencode/plugins/tri-models/config.js')).main()"],
            stdin:JSON.stringify({action:'probe',revision,id,kind,locale:t('zh','en')}),timeout:100});
          if(!res.ok)throw Error();
          const result=JSON.parse(res.stdout);
          results.push({kind,ms:Date.now()-begin,...result});
          if(result.error||/^HTTP (401|403|429)/.test(result.detail))break;
        }
      }catch{results.push({kind:current,error:t('本地体检进程失败或超时','Local check failed or timed out.')});}
      finally{running=false;current='';signal.Fire();}
    });
  }
  function render(view){
    signal.Version();
    reconcile();
    const models=config()?.models||[];
    const text=(s,props={})=>ui.text(s,{size:13,wrap:true,...props});
    const hint=s=>text(s,{size:12,color:'text-weak'});
    const row=children=>ui.row({align:'center',w:'full',gap:8,wrap:true},children);
    const button=(text,fn,variant='outline',disabled=running)=>ui.button({text,variant,disabled,size:'small',onPress:view.Handler(fn)});
    const idx=models.findIndex(m=>m.id===selected);
    const change=i=>{selected=models[(idx+i+models.length)%models.length].id;results=[];signal.Fire();};
    const out=[text(t('选择模型','Select a model'),{size:15,weight:'semibold'})];
    if(idx<0&&!running)out.push(hint(t('请先在「自定义模型」中添加模型。','Add a model under Custom Models first.')));
    else {
      out.push(row([button(t('上一个','Previous'),()=>change(-1),'ghost',running||models.length<2),text(selected,{grow:1,weight:'semibold'}),hint(`${idx+1}/${models.length}`),button(t('下一个','Next'),()=>change(1),'ghost',running||models.length<2)]),
        row(suites.map(([name],i)=>button(name,()=>{mode=i;results=[];signal.Fire();},mode===i?'contrast':'outline'))),
        hint(suites[mode][1].map(k=>labels[k]).join(' · ')),
        hint(t(`仅向已保存的 custom 网关发送测试题，最多 ${suites[mode][1].length} 次请求，可能计费。离开设置页后体检会继续。`,
          `Only the saved custom gateway receives test prompts. Request limit: ${suites[mode][1].length}. Charges may apply. Checks continue after you leave Settings.`)));
      if(mode>=2)out.push(hint(t('TraceOne · Codex Low 48 对行为指纹。仅供参考，无法证明实际模型身份。','TraceOne · 48 Codex Low prompt pairs. Results cannot establish the actual model identity.')));
      const passed=results.filter(r=>r.pass===true).length;
      const progress=t(`已检查 ${results.length} 项 · 通过 ${passed} 项`,`${passed} of ${results.length} checks passed`);
      out.push(row([text(running?(stop?t('本项完成后停止','Stopping after this check'):t('正在检查：','Checking: ')+(labels[current]||t('准备中','Preparing'))):results.length?progress:t('等待开始','Ready'),{grow:1}),
        running?button(t('停止后续检查','Stop after current check'),()=>{stop=true;signal.Fire();},'outline',stop):button(t('开始体检','Start checks'),start,'contrast')]));
      for(const r of results){
        const status=r.error?t('错误','Error'):r.pass===null?t('不确定','Inconclusive'):r.pass?t('通过','Passed'):r.kind==='trace'?t('不一致','Mismatch'):t('未通过','Failed');
        out.push(ui.col({w:'full',pad:10,gap:5,fill:'surface-1',radius:8},[
          row([text(labels[r.kind],{grow:1,weight:'semibold'}),hint(r.ms?r.ms+' ms':''),text(status)]),hint(r.error||r.detail)]));
      }
    }
    return ui.col({w:'full',pad:16,gap:14,border:'border-weak',borderWidth:1,radius:12,fill:'surface-1'},out);
  }
  return {render};
};
