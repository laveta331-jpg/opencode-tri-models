const plugin = require('@opencode/plugin');
const ui = require('@opencode/ui');
const rank = require('./rank.js');
const PAGE = 20;

module.exports = plugin.defineWindow(ctx => {
  const t=require('./language.js')(ctx);
  const locale=t('zh','en');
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
          stdin:JSON.stringify({action,days,locale}),timeout:65});
        if(res.timedOut){syncError=t('更新超时，已保留上次资料。请稍后重试。','Sync timed out. Previous data was kept. Try again later.');return;}
        if(!res.ok)throw Error();
        const result=JSON.parse(res.stdout);
        if(result.error)syncError=result.error;
        else {
          library=result;
          offset=0;
          if(action==='interval')syncMessage=t(`已保存：每 ${result.days} 天自动同步`,`Auto-sync interval saved: ${result.days} day(s)`);
          if(action==='sync'||action==='tick'){
            const ok=result.rows.filter(s=>s.ok).length;
            const failed=result.rows.length-ok;
            const seconds=Math.ceil((Date.now()-start)/1000);
            syncMessage=t(`同步完成 · ${ok}/${result.rows.length} 个来源成功${failed?'，'+failed+t(' 个失败',' failed'):''} · ${result.models.length} 个模型 ID · 耗时 ${seconds} 秒`,
              `Synced ${ok}/${result.rows.length} sources${failed?', '+failed+' failed':''} · ${result.models.length} model IDs · ${seconds}s`);
          }
        }
      }catch{syncError=t('资料库更新失败，已保留现有资料','Sync failed. Previous data was kept.');}
      finally{
        syncing=false;syncAction='';refresh();
        if(action==='sync'||action==='interval'){
          const toast=ctx.GetService('Toast');
          if(syncError)toast.Error(t('模型资料同步','Catalog Sync'),syncError);
          else toast.Info(t('模型资料同步','Catalog Sync'),syncMessage);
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
    edit.feedback=m.id+' · '+(count?t(`已补齐 ${count} 项，保存后生效`,`Fields filled: ${count}. Save to apply.`):t('没有可补齐的空项','No empty fields to fill.'));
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
          stdin:JSON.stringify({action,revision:data?.revision,...args,locale}),timeout:18});
        if (!res.ok) throw Error();
        const result = JSON.parse(res.stdout);
        if (result.error) { error=result.error; return; }
        if(action==='discover') {
          found=result.ids;
          page=0;
          notice=t(`发现 ${found.length} 个模型`,`Models found: ${found.length}`) + (unsaved()?t('，请先保存连接再添加模型','. Save the connection before adding models.'):'');
          return;
        }
        data=result;
        if(action==='load'||action==='connect') {
          editors.url.SetText(data.url || '');
          editors.key.SetText('');
          if(action==='load') found=undefined;
        }
        edit=undefined;
        if(action!=='load') notice=action==='default'?t('已设置全局默认模型，当前会话选择保持不变','Global default updated. Your current session keeps its model.'):t('已保存到全局配置','Saved to global settings.');
      } catch { error=t('读取或保存失败，请检查本机 Node.js 和插件路径','Could not read or save settings. Check Node.js and the plugin path.'); }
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
    const params=(m,fallback='—')=>`${t('上下文','Context')} ${m.context||fallback}    ${t('最大输出','Max output')} ${m.output||fallback}    ${t('推理','Reasoning')} ${m.effort||fallback}`;
    function results(pick){
      const terms=value('search').toLowerCase().split(/[\s./_-]+/).filter(Boolean);
      const ids=!pick&&source?library.rows.find(s=>s.id===source)?.ids:null;
      const list=library.models.filter(m=>(!ids||ids.includes(m.id))&&terms.every(t=>m.id.toLowerCase().includes(t)));
      const out=[hint(t(`匹配记录 · ${list.length}（合并各来源资料）`,`Matches across all sources: ${list.length}`))];
      for(const m of list.slice(offset,offset+PAGE)){
        const details=[text(m.id,{grow:1,wrap:true,weight:'semibold'})];
        if(pick)details.push(button(t('补齐空项','Fill blanks'),()=>fill(m)));
        out.push(row(details),hint(params(m)));
        if(!pick){
          const caps=['image','video','tools'].filter(k=>m[k]).map(k=>({image:t('图片','Images'),video:t('视频','Video'),tools:t('工具','Tools')})[k]);
          if(caps.length)out.push(hint(t('支持：','Supports: ')+caps.join(t('、',', '))));
        }
      }
      if(list.length>PAGE||offset)out.push(row([
        ...(offset?[button(t('上一页','Previous'),()=>{offset=Math.max(0,offset-PAGE);refresh();})]:[]),
        hint(`${1+offset/PAGE} / ${Math.ceil(list.length/PAGE)}`),
        ...(offset+PAGE<list.length?[button(t('下一页','Next'),()=>{offset+=PAGE;refresh();})]:[])]));
      return out;
    }
    if(renderingLibrary){
      const date=stamp=>stamp?new Date(stamp).toLocaleString(locale):t('尚未同步','Never synced');
      const pending=syncAction==='interval'?t('保存中…','Saving…'):syncAction==='status'?t('读取中…','Loading…'):t('同步中…','Syncing…');
      const syncButton=(label,fn,variant)=>ui.button({text:label,variant,size:'small',disabled:syncing,onPress:view.Handler(fn)});
      const head=[row([title(t('模型资料同步','Catalog Sync')),syncButton(syncing?pending:t('立即同步','Sync now'),()=>catalog('sync'),'contrast')]),
        hint(t('仅获取厂商公开资料，不发送网关地址或密钥。同步不会覆盖手动参数。','Only public documentation is fetched. Your gateway URL and key stay private. Manual settings are preserved.'))];
      if(syncing)head.push(text(syncAction==='sync'||syncAction==='tick'?t('正在查询厂商资料，通常需要几秒至 45 秒。可以切换页面，完成后会显示结果。','Fetching model details. This may take up to 45 seconds. You can leave this page while sync runs.'):pending));
      if(syncError)head.push(text(syncError,{color:'status-danger',wrap:true}));
      if(syncMessage)head.push(text(syncMessage,{weight:'semibold',wrap:true}));
      if(!library)return card(head);
      head.push(row([text(t('自动同步周期','Auto-sync')),...[1,3,7,14,30,90].map(n=>syncButton(n+t(' 天',n===1?' day':' days'),()=>catalog('interval',n),library.days===n?'contrast':'outline'))]),
        hint(t(`最近尝试：${library.lastText}    下次检查：${library.nextText}`,`Last attempt: ${library.lastText}    Next check: ${library.nextText}`)));
      const rows=[row([title(t('官方来源','Official sources')+` · ${library.rows.length}`),hint(library.models.length+t(' 个模型 ID',' model IDs'))]),
        field('search',t('搜索已同步的模型 ID，例如 gemini 4 argon','Search model IDs, e.g. gemini 4 argon'),{clearable:true})];
      if(value('search')||source){
        if(source)rows.push(button(t('清除来源筛选','Clear source filter'),()=>{source='';offset=0;refresh();}));
        rows.push(...results(false));
      }
      for(const s of library.rows){
        const status=s.ok?t('已同步','Synced'):s.baseline?t('离线参考','Offline data'):s.ok===false?t('同步失败','Sync failed'):t('待同步','Pending');
        rows.push(row([button(source===s.id?t('收起','Collapse'):t('查看','View'),()=>{source=source===s.id?'':s.id;offset=0;refresh();},'ghost'),
          text(s.label,{grow:1,wrap:true}),text(status,{color:s.ok===false?'status-danger':'text-weak'}),hint(t('模型数 ','Models: ')+s.ids.length)]));
        if(s.ok===false)rows.push(hint(`${s.error}${s.success?t(' · 保留上次成功资料 ',' · Using cached data from ')+date(s.success):''}`));
        if(s.ok&&s.incomplete)rows.push(hint(t(`${s.incomplete} 个模型未取得最新详情，已有参数沿用缓存。`,`Missing details for ${s.incomplete} model(s). Using cached values where available.`)));
      }
      return col([card(head),card(rows)],{gap:14});
    }
    const reload=button(t('刷新','Refresh'),()=>request('load'),'ghost');
    if(!data) return col([hint(error||t('正在读取全局配置…','Loading global settings…')),reload]);
    const connect=action=>request(action,{url:value('url'),key:value('key')});
    const sections=[card([
      row([title(t('连接信息','Connection')),reload]),
      hint(t('OpenAI 兼容 · custom    默认：','OpenAI-compatible · custom    Default: ')+(data.defaultID||t('未指定','Not set'))),
      text('Base URL'),field('url','https://api.example.com/v1'),
      text('API Key'),field('key',data.hasKey?t('已配置 · 留空保留','Saved · Leave blank to keep'):t('可选','Optional'),{secure:true}),
      hint(t('发现模型只查询列表。更改地址后需重新输入密钥。HTTP 连接会明文传输密钥。','Discovery only lists models. Re-enter the key after changing the URL. HTTP sends your key in plain text.')),
      row([button(t('发现模型','Discover models'),()=>connect('discover'),'contrast'),button(t('保存连接','Save connection'),()=>connect('connect'))])
    ])];
    if(error||busy||notice) sections.push(text(busy?t('处理中…','Working…'):error||notice,{wrap:true,color:error?'status-danger':'text-weak'}));
    const form=()=>{
      const save=()=>request('save',{add:edit.add,id:value('id'),name:value('name')||value('id'),context:value('context'),output:value('output'),effort:value('effort')});
      const controls=[button(t('保存模型','Save model'),save,'contrast'),button(t('取消','Cancel'),()=>{edit=undefined;error='';refresh();})];
      if(!edit.add && data.defaultID!=='custom/'+edit.id) controls.push(button(confirm?t('确认删除','Confirm deletion'):t('删除模型','Delete model'),()=>{
        if(confirm) request('delete',{id:edit.id}); else {confirm=true;refresh();}
      },'danger'));
      const matched=match(value('id'));
      const choices=[row([text(matched?t('已匹配 · ','Matched · ')+matched.id:t('未找到同名资料','No matching model'),{grow:1}),
        ...(matched?[button(t('一键补齐','Autofill'),()=>fill(matched),'contrast')]:[]),
        button(picking?t('收起资料库','Hide catalog'):t('手动匹配','Match manually'),()=>{picking=!picking;offset=0;editors.search.SetText('');refresh();})])];
      if(matched)choices.push(hint(params(matched)));
      if(edit.feedback)choices.push(hint(edit.feedback));
      if(picking&&library)choices.push(field('search',t('搜索资料库中的模型 ID','Search catalog by model ID'),{clearable:true}),...results(true));
      return col([text(t('模型 ID','Model ID')),field('id',t('例如 gpt-6.3-astra','e.g. gpt-6.3-astra'),{readOnly:!edit.add}),...choices,
        text(t('显示名称','Display name')),field('name',t('留空使用模型 ID','Leave blank to use the model ID')),
        row(['context','output'].map(k=>col([text(k==='context'?t('上下文长度','Context length'):t('最大输出','Max output')),field(k,t('自动','Auto'))],{grow:1,w:160}))),
        text(t('推理档位','Reasoning levels')),field('effort','off / low / medium / high'),
        hint(t('用逗号或 / 分隔。off 对应关闭推理，填“禁用”表示不支持推理。留空使用自动配置。','Separate levels with commas or /. Use off to allow disabling reasoning, or disabled for unsupported models. Leave blank for automatic settings.')),row(controls)],{pad:10});
    };
    if(found) {
      const list=[row([title(t('可用模型','Available models')+` · ${found.length}`),button(t('收起','Collapse'),()=>{found=undefined;refresh();},'ghost')])];
      for(const id of found.slice(page*PAGE,(page+1)*PAGE)) {
        const exists=data.models.some(m=>m.id===id);
        list.push(row([text(id,{grow:1,truncate:true}),exists?hint(t('已配置','Configured')):button(t('添加','Add'),()=>{
          if(unsaved()){error=t('请先保存连接再添加模型','Save the connection before adding models.');refresh();return;}
          start({id,name:id},true);found=undefined;
        })]));
      }
      const nav=[];
      if(page) nav.push(button(t('上一页','Previous'),()=>{page--;refresh();}));
      if(found.length>PAGE)nav.push(hint(`${page+1} / ${Math.ceil(found.length/PAGE)}`));
      if(found.length>(page+1)*PAGE) nav.push(button(t('下一页','Next'),()=>{page++;refresh();}));
      if(nav.length) list.push(row(nav));
      sections.push(card(list));
    }
    const models=[row([title(t('已配置模型','Configured models')+` · ${data.models.length}`),button(t('手动添加','Add manually'),()=>start({id:''},true))])];
    if(edit?.add) models.push(form());
    const pages=Math.ceil(data.models.length/PAGE);
    configuredPage=Math.max(0,Math.min(configuredPage,pages-1));
    for(const m of data.models.slice(configuredPage*PAGE,(configuredPage+1)*PAGE)) {
      const active=data.defaultID==='custom/'+m.id;
      const opened=edit&&!edit.add&&edit.id===m.id;
      const controls=[text(m.name===m.id?m.id:`${m.name} · ${m.id}`,{weight:'semibold',grow:1,wrap:true}),
        active?ui.badge({text:t('默认模型','Default'),variant:'accent'}):button(t('设为默认','Set default'),()=>request('default',{id:m.id}),'ghost'),
        button(opened?t('收起','Collapse'):t('编辑参数','Edit'),()=>{if(opened){edit=undefined;refresh();}else start(m,false);},'ghost')];
      const parts=[row(controls),hint(params(m,t('自动','Auto')))];
      if(opened) parts.push(form());
      models.push(col(parts,{pad:8}));
    }
    if(pages>1) models.push(row([
      ...(configuredPage?[button(t('上一页','Previous'),()=>{configuredPage--;refresh();})]:[]),
      hint(`${configuredPage+1} / ${pages}`),
      ...(configuredPage+1<pages?[button(t('下一页','Next'),()=>{configuredPage++;refresh();})]:[])]));
    sections.push(card(models));
    return col(sections,{gap:14});
  }
  const health=require('./health.js')(ctx,ui,()=>data);
  const tabs=[{id:'models',label:t('自定义模型','Custom Models')},{id:'library',label:t('模型资料同步','Catalog Sync')},{id:'health',label:t('模型体检中心','Health Check')}];
  let active='models';
  function select(id){
    if(!tabs.some(tab=>tab.id===id))return;
    active=id;
    refresh();
  }
  ctx.AddSettingsPage({id:'models',title:t('模型管理','Model Management'),icon:'models',render(view){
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
