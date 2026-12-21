module.exports=function(ctx,ui,config){
  const process=ctx.GetService('Process');
  const signal=ctx.CreateSignal();
  const labels={basic:'连通与指令',stream:'流式输出',tools:'工具调用',json:'JSON 格式',trace:'行为指纹'};
  const suites=[['快速检查',['basic']],['接口体检',['basic','stream','tools','json']],['TraceOne',['trace']],['综合体检',Object.keys(labels)]];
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
            stdin:JSON.stringify({action:'probe',revision,id,kind}),timeout:100});
          if(!res.ok)throw Error();
          const result=JSON.parse(res.stdout);
          results.push({kind,ms:Date.now()-begin,...result});
          if(result.error||/^HTTP (401|403|429)/.test(result.detail))break;
        }
      }catch{results.push({kind:current,error:'本地体检进程失败或超时'});}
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
    const out=[text('选择模型',{size:15,weight:'semibold'})];
    if(idx<0&&!running)out.push(hint('请先在「自定义模型」中添加模型。'));
    else {
      out.push(row([button('上一个',()=>change(-1),'ghost',running||models.length<2),text(selected,{grow:1,weight:'semibold'}),hint(`${idx+1}/${models.length}`),button('下一个',()=>change(1),'ghost',running||models.length<2)]),
        row(suites.map(([name],i)=>button(name,()=>{mode=i;results=[];signal.Fire();},mode===i?'contrast':'outline'))),
        hint(suites[mode][1].map(k=>labels[k]).join(' · ')),
        hint(`仅向已保存的 custom 网关发送测试题，最多 ${suites[mode][1].length} 次请求，可能计费。离开设置页后体检会继续。`));
      if(mode>=2)out.push(hint('TraceOne · Codex Low 48 对行为指纹。仅供参考，无法证明实际模型身份。'));
      const passed=results.filter(r=>r.pass===true).length;
      out.push(row([text(running?(stop?'本项完成后停止':`正在检查：${labels[current]||'准备中'}`):results.length?`已检查 ${results.length} 项 · 通过 ${passed} 项`:'等待开始',{grow:1}),
        running?button('停止后续检查',()=>{stop=true;signal.Fire();},'outline',stop):button('开始体检',start,'contrast')]));
      for(const r of results){
        const status=r.error?'错误':r.pass===null?'不确定':r.pass?'通过':r.kind==='trace'?'不一致':'未通过';
        out.push(ui.col({w:'full',pad:10,gap:5,fill:'surface-1',radius:8},[
          row([text(labels[r.kind],{grow:1,weight:'semibold'}),hint(r.ms?r.ms+' ms':''),text(status)]),hint(r.error||r.detail)]));
      }
    }
    return ui.col({w:'full',pad:16,gap:14,border:'border-weak',borderWidth:1,radius:12,fill:'surface-1'},out);
  }
  return {render};
};
