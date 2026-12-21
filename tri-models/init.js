const plugin = require('@opencode/plugin');
const ui = require('@opencode/ui');
const rank = require('./rank.js');
const PAGE = 20;

module.exports = plugin.defineWindow(ctx => {
  const process = ctx.GetService('Process');
  const layout=ctx.GetService('Layout');
  let configuredPage=0;
  const changed = ctx.CreateSignal();
  const editors = {};
  for (const k of ['url','key','id','name','context','output','effort']) editors[k] = ctx.CreateEditor('');
  const value = k => editors[k].Text().trim();
  let data, busy = false, notice = '', error = '', found, page = 0, edit, confirm = false;
  const unsaved = () => value('url') !== (data.url || '') || !!value('key');
  const refresh = () => changed.Fire();
  let library, syncing=false, syncError='', source='', offset=0, picking=false;
  let syncMessage='',syncAction='';
  editors.search=ctx.CreateEditor('');
  editors.search.Changed.Connect(()=>{offset=0;refresh();});
  editors.id.Changed.Connect(refresh);
  function catalog(action,days){
    if(syncing)return;
    syncing=true;syncAction=action;syncError='';syncMessage='';refresh();
    const start=Date.now();
    task.spawn(async()=>{
      try {
        const res=await process.RunAsync({program:'node',
          args:['-e',"import(require('node:url').pathToFileURL(require('node:path').join(require('node:os').homedir(),'.config/opencode/plugins/tri-models/catalog/main.js')).href)"],
          stdin:JSON.stringify({action,days}),timeout:65});
        if(res.timedOut){syncError='更新超时，已保留上次资料。请稍后重试。';return;}
        if(!res.ok)throw Error();
        const result=JSON.parse(res.stdout);
        if(result.error)syncError=result.error;
        else {
          library=result;
          offset=0;
          if(action==='interval')syncMessage=`已保存：每 ${result.days} 天自动同步`;
          if(action==='sync'||action==='tick'){
            const ok=result.rows.filter(s=>s.ok).length;
            const failed=result.rows.length-ok;
            syncMessage=`同步完成 · ${ok}/${result.rows.length} 个来源成功${failed?'，'+failed+' 个失败':''} · ${result.models.length} 个模型 ID · 耗时 ${Math.ceil((Date.now()-start)/1000)} 秒`;
          }
        }
      }catch{syncError='资料库更新失败，已保留现有资料';}
      finally{
        syncing=false;syncAction='';refresh();
        if(action==='sync'||action==='interval'){
          const toast=ctx.GetService('Toast');
          if(syncError)toast.Error('模型资料同步',syncError);
          else toast.Info('模型资料同步',syncMessage);
        }
      }
    });
  }
  function schedule(){
    if(!library || Date.now()>=library.next)catalog('tick');
    task.delay(300,schedule);
  }
  catalog('status');
  task.delay(5,schedule);
  function match(id){
    let best=0,selected;
    for(const m of library?.models||[]){
      const score=rank(id,m.id);
      if(score>best){best=score;selected=m;}
    }
    return selected;
  }
  function fill(m){
    let count=0;
    for(const k of ['context','output','effort']){
      if(!value(k)&&m[k]){editors[k].SetText(String(m[k]));count++;}
    }
    edit.feedback=`${m.id} · ${count?'已补齐 '+count+' 项，保存后生效':'没有可补齐的空项'}`;
    picking=false;refresh();
  }
  function start(model, add) {
    edit = {id:model.id,add};
    picking=false;
    confirm = false;
    for(const k of ['id','name','context','output','effort']) editors[k].SetText(String(model[k]??''));
    if(add && model.id && match(model.id))fill(match(model.id));
    notice = error = '';
    refresh();
  }
  function request(action, args={}) {
    if (busy) return;
    busy=true;
    notice=error='';
    refresh();
    task.spawn(async()=>{
      try {
        const res = await process.RunAsync({program:'node',
          args:['-e',"require(require('node:path').join(require('node:os').homedir(),'.config/opencode/plugins/tri-models/config.js')).main()"],
          stdin:JSON.stringify({action,revision:data?.revision,...args}),timeout:18});
        if (!res.ok) throw Error();
        const result = JSON.parse(res.stdout);
        if (result.error) { error=result.error; return; }
        if(action==='discover') {
          found=result.ids;
          page=0;
          notice=`发现 ${found.length} 个模型` + (unsaved()?'，请先保存连接再添加模型':'');
          return;
        }
        data=result;
        if(action==='load'||action==='connect') {
          editors.url.SetText(data.url || '');
          editors.key.SetText('');
          if(action==='load') found=undefined;
        }
        edit=undefined;
        if(action!=='load') notice=action==='default'?'已设置全局默认模型，当前会话选择保持不变':'已保存到全局配置';
      } catch { error='读取或保存失败，请检查本机 Node.js 和插件路径'; }
      finally {busy=false;refresh();}
    });
  }
  function render(view,renderingLibrary) {
    changed.Version();
    const text = (s,p={})=>ui.text(s,{size:13,...p});
    const title = s=>text(s,{size:15,weight:'semibold',grow:1});
    const hint = s=>text(s,{size:12,color:'text-weak',wrap:true});
    const col = (children,props={})=>ui.col({gap:9,w:'full',...props},children);
    const row = children=>ui.row({gap:8,w:'full',align:'center',wrap:true},children);
    const card = children=>col(children,{pad:16,border:'border-weak',borderWidth:1,radius:12,fill:'surface-1',gap:12});
    const button = (text,fn,variant='outline')=>ui.button({text,variant,size:'small',disabled:busy,onPress:view.Handler(()=>{if(!busy)fn();})});
    const field = (key,placeholder,props={})=>ui.field({key,editor:editors[key],placeholder,w:'full',disabled:busy,...props});
    const params=m=>`上下文 ${m.context||'—'}    最大输出 ${m.output||'—'}    推理 ${m.effort||'—'}`;
    function results(pick){
      const terms=value('search').toLowerCase().split(/[\s./_-]+/).filter(Boolean);
      const ids=!pick&&source?library.rows.find(s=>s.id===source)?.ids:null;
      const list=library.models.filter(m=>(!ids||ids.includes(m.id))&&terms.every(t=>m.id.toLowerCase().includes(t)));
      const out=[hint(`匹配记录 · ${list.length}（合并各来源资料）`)];
      for(const m of list.slice(offset,offset+PAGE)){
        const details=[text(m.id,{grow:1,wrap:true,weight:'semibold'})];
        if(pick)details.push(button('补齐空项',()=>fill(m)));
        out.push(row(details),hint(params(m)));
        if(!pick){
          const caps=['image','video','tools'].filter(k=>m[k]).map(k=>({image:'图片',video:'视频',tools:'工具'})[k]);
          if(caps.length)out.push(hint('支持：'+caps.join('、')));
        }
      }
      if(list.length>PAGE||offset)out.push(row([
        ...(offset?[button('上一页',()=>{offset=Math.max(0,offset-PAGE);refresh();})]:[]),
        hint(`${1+offset/PAGE} / ${Math.ceil(list.length/PAGE)}`),
        ...(offset+PAGE<list.length?[button('下一页',()=>{offset+=PAGE;refresh();})]:[])]));
      return out;
    }
    if(renderingLibrary){
      const date=t=>t?new Date(t).toLocaleString():'尚未同步';
      const pending=syncAction==='interval'?'保存中…':syncAction==='status'?'读取中…':'同步中…';
      const syncButton=(label,fn,variant)=>ui.button({text:label,variant,size:'small',disabled:syncing,onPress:view.Handler(fn)});
      const head=[row([title('模型资料同步'),syncButton(syncing?pending:'立即同步',()=>catalog('sync'),'contrast')]),
        hint('仅获取厂商公开资料，不发送网关地址或密钥。同步不会覆盖手动参数。')];
      if(syncing)head.push(text(syncAction==='sync'||syncAction==='tick'?'正在查询厂商资料，通常需要几秒至 45 秒。可以切换页面，完成后会显示结果。':pending));
      if(syncError)head.push(text(syncError,{color:'status-danger',wrap:true}));
      if(syncMessage)head.push(text(syncMessage,{weight:'semibold',wrap:true}));
      if(!library)return card(head);
      head.push(row([text('自动同步周期'),...[1,3,7,14,30,90].map(n=>syncButton(n+' 天',()=>catalog('interval',n),library.days===n?'contrast':'outline'))]),
        hint(`最近尝试：${library.lastText}    下次检查：${library.nextText}`));
      const rows=[row([title(`官方来源 · ${library.rows.length}`),hint(`${library.models.length} 个模型 ID`)]),
        field('search','搜索已同步的模型 ID，例如 gemini 4 argon',{clearable:true})];
      if(value('search')||source){
        if(source)rows.push(button('清除来源筛选',()=>{source='';offset=0;refresh();}));
        rows.push(...results(false));
      }
      for(const s of library.rows){
        const status=s.ok?'已同步':s.baseline?'离线参考':s.ok===false?'同步失败':'待同步';
        rows.push(row([button(source===s.id?'收起':'查看',()=>{source=source===s.id?'':s.id;offset=0;refresh();},'ghost'),
          text(s.label,{grow:1,wrap:true}),text(status,{color:s.ok===false?'status-danger':'text-weak'}),hint('模型数 '+s.ids.length)]));
        if(s.ok===false)rows.push(hint(`${s.error}${s.success?' · 保留上次成功资料 '+date(s.success):''}`));
        if(s.ok&&s.incomplete)rows.push(hint(`${s.incomplete} 个模型未取得最新详情，已有参数沿用缓存。`));
      }
      return col([card(head),card(rows)],{gap:14});
    }
    const reload=button('刷新',()=>request('load'),'ghost');
    if(!data) return col([hint(error||'正在读取全局配置…'),reload]);
    const connect=action=>request(action,{url:value('url'),key:value('key')});
    const sections=[card([
      row([title('连接信息'),reload]),
      hint(`OpenAI 兼容 · custom    默认：${data.defaultID||'未指定'}`),
      text('Base URL'),field('url','https://api.example.com/v1'),
      text('API Key'),field('key',data.hasKey?'已配置 · 留空保留':'可选',{secure:true}),
      hint('发现模型只查询列表。更改地址后需重新输入密钥。HTTP 连接会明文传输密钥。'),
      row([button('发现模型',()=>connect('discover'),'contrast'),button('保存连接',()=>connect('connect'))])
    ])];
    if(error||busy||notice) sections.push(text(busy?'处理中…':error||notice,{wrap:true,color:error?'status-danger':'text-weak'}));
    const form=()=>{
      const save=()=>request('save',{add:edit.add,id:value('id'),name:value('name')||value('id'),context:value('context'),output:value('output'),effort:value('effort')});
      const controls=[button('保存模型',save,'contrast'),button('取消',()=>{edit=undefined;error='';refresh();})];
      if(!edit.add && data.defaultID!=='custom/'+edit.id) controls.push(button(confirm?'确认删除':'删除模型',()=>{
        if(confirm) request('delete',{id:edit.id}); else {confirm=true;refresh();}
      },'danger'));
      const matched=match(value('id'));
      const choices=[row([text(matched?'已匹配 · '+matched.id:'未找到同名资料',{grow:1}),
        ...(matched?[button('一键补齐',()=>fill(matched),'contrast')]:[]),
        button(picking?'收起资料库':'手动匹配',()=>{picking=!picking;offset=0;editors.search.SetText('');refresh();})])];
      if(matched)choices.push(hint(params(matched)));
      if(edit.feedback)choices.push(hint(edit.feedback));
      if(picking&&library)choices.push(field('search','搜索资料库中的模型 ID',{clearable:true}),...results(true));
      return col([text('模型 ID'),field('id','例如 gpt-6.3-astra',{readOnly:!edit.add}),...choices,
        text('显示名称'),field('name','留空使用模型 ID'),
        row(['context','output'].map(k=>col([text(k==='context'?'上下文长度':'最大输出'),field(k,'自动')],{grow:1,w:160}))),
        text('推理档位'),field('effort','off / low / medium / high'),
        hint('用逗号或 / 分隔。off 对应关闭推理，填“禁用”表示不支持推理。留空使用自动配置。'),row(controls)],{pad:10});
    };
    if(found) {
      const list=[row([title(`可用模型 · ${found.length}`),button('收起',()=>{found=undefined;refresh();},'ghost')])];
      for(const id of found.slice(page*PAGE,(page+1)*PAGE)) {
        const exists=data.models.some(m=>m.id===id);
        list.push(row([text(id,{grow:1,truncate:true}),exists?hint('已配置'):button('添加',()=>{
          if(unsaved()){error='请先保存连接再添加模型';refresh();return;}
          start({id,name:id},true);found=undefined;
        })]));
      }
      const nav=[];
      if(page) nav.push(button('上一页',()=>{page--;refresh();}));
      if(found.length>PAGE)nav.push(hint(`${page+1} / ${Math.ceil(found.length/PAGE)}`));
      if(found.length>(page+1)*PAGE) nav.push(button('下一页',()=>{page++;refresh();}));
      if(nav.length) list.push(row(nav));
      sections.push(card(list));
    }
    const models=[row([title(`已配置模型 · ${data.models.length}`),button('手动添加',()=>start({id:''},true))])];
    if(edit?.add) models.push(form());
    const pages=Math.ceil(data.models.length/PAGE);
    configuredPage=Math.max(0,Math.min(configuredPage,pages-1));
    for(const m of data.models.slice(configuredPage*PAGE,(configuredPage+1)*PAGE)) {
      const active=data.defaultID==='custom/'+m.id;
      const opened=edit&&!edit.add&&edit.id===m.id;
      const controls=[text(m.name===m.id?m.id:`${m.name} · ${m.id}`,{weight:'semibold',grow:1,wrap:true}),
        active?ui.badge({text:'默认模型',variant:'accent'}):button('设为默认',()=>request('default',{id:m.id}),'ghost'),
        button(opened?'收起':'编辑参数',()=>{if(opened){edit=undefined;refresh();}else start(m,false);},'ghost')];
      const parts=[row(controls),hint(`上下文：${m.context??'自动'}    最大输出：${m.output??'自动'}    推理档位：${m.effort||'自动'}`)];
      if(opened) parts.push(form());
      models.push(col(parts,{pad:8}));
    }
    if(pages>1) models.push(row([
      ...(configuredPage?[button('上一页',()=>{configuredPage--;refresh();})]:[]),
      hint(`${configuredPage+1} / ${pages}`),
      ...(configuredPage+1<pages?[button('下一页',()=>{configuredPage++;refresh();})]:[])]));
    sections.push(card(models));
    return col(sections,{gap:14});
  }
  const health=require('./health.js')(ctx,ui,()=>data);
  const tabs=[{id:'models',label:'自定义模型'},{id:'library',label:'模型资料同步'},{id:'health',label:'模型体检中心'}];
  let active='models';
  function select(id){
    if(!tabs.some(tab=>tab.id===id))return;
    active=id;
    refresh();
  }
  ctx.AddSettingsPage({id:'models',title:'模型管理',icon:'models',render(view){
    changed.Version();
    return ui.col({w:'full',gap:16},[
      ui.tabs({value:active,variant:'underline',items:tabs,onChange:view.Handler(ev=>select(ev.value))}),
      ui.col({key:active,w:'full'},[active==='health'?health.render(view):render(view,active==='library')])
    ]);
  }});
  for(const {id,label} of tabs){
    ctx.AddCommand({id:id==='health'?'health-open':'open-'+id,title:label,run:()=>{
      select(id);
      layout.OpenSettings('models');
    }});
  }
  request('load');
});
