// 暂存独立于稿件版本。每次手动保存或切换后换用全新的窗口标识。
let buffer=null,notice=0;
const uid=()=>crypto.randomUUID?.()||Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join('');
function badge(s,cls=''){
 $('protect').textContent=s;$('protect').className='protect '+cls
}
function release(){
 if(buffer)clearTimeout(buffer.timer);
 buffer=null;
 badge(!session?.recovery?'工作台状态':preview?'演示暂存':'恢复中心')
}
function schedule(){
 if(!session?.recovery||!session.write)return;
 const b=buffer??={slot:uid(),seq:0,ack:0,delay:1500,started:Date.now(),timer:null,inflight:null};
 b.seq++;clearTimeout(b.timer);
 badge('等待暂存','amber');
 b.timer=setTimeout(()=>checkpoint(b),Math.max(0,Math.min(1500,10000-(Date.now()-b.started))));
 b.timer.unref?.()
}
function capture(b){
 return {slot:b.slot,seq:b.seq,kind:draftKind,expected:active?.rev||0,...(active?{item:active.item}:{}),
  title:$('title').value,body:$('body').value,...(draftKind==='chapter'?{story:JSON.stringify(logDraft)}:{})}
}
async function checkpoint(b=buffer){
 if(!b||buffer!==b||!dirty)return false;
 if(b.ack===b.seq)return true;
 if(b.inflight){await b.inflight;if(b!==buffer)return false;if(b.ack===b.seq)return true;if(b.sent===b.seq)return false;return checkpoint(b)}
 clearTimeout(b.timer);
 const payload=capture(b);b.sent=payload.seq;badge('暂存中…');
 b.inflight=(async()=>{
  try{
   const v=await tool('put_recovery',payload);
   if(v.slot!==payload.slot||v.seq!==payload.seq)throw Error('MISMATCH');
   if(buffer!==b)return false;
   b.ack=v.seq;b.delay=1500;b.started=Date.now();
   if(b.seq===v.seq)badge(preview?'本页已暂存':'已自动暂存','green');
   return b.seq===v.seq
  }catch(e){
   if(buffer!==b)return false;
   if(['CONFLICT','UNAVAILABLE','INVALID'].includes(e.message)){
    badge('暂存失败','amber');status('请保留当前窗口，检查权限、版本或长度。可复制正文。')
   }else{
    badge('未连通 · 重试中','amber');
    b.delay=Math.min(30000,b.delay*2);clearTimeout(b.timer);
    b.timer=setTimeout(()=>checkpoint(b),b.delay);b.timer.unref?.()
   }
   return false
  }finally{b.inflight=null}
 })();
 return b.inflight
}
async function pendingNotice(){
 if(!session?.recovery)return;
 const id=++notice;
 try{
  const out=await tool('list_recovery',{});
  if(id===notice&&!dirty&&out.rows.length)badge('可恢复 '+out.rows.length+(out.next?'＋':''),'on')
 }catch{if(id===notice&&!dirty)badge('恢复检查失败','amber')}
}
function discardCurrent(){
 return busy(async()=>{
  if(buffer){
   const b=buffer;
   try{await tool('discard_recovery',{slot:b.slot,seq:b.seq})}
   catch{$('modal').close();status('清理未确认，已保留当前修改。');return}
  }
  show(active,draftKind);await pendingNotice()
 })
}
function recoveryCenter(){
 if(!session||locked)return;
 const d=modal('恢复中心');
 make(d,'p',preview?'演示副本只在当前页面有效。刷新或关闭页面会重置全部样稿。':session.recovery?'停止输入约 1.5 秒后自动写入本机恢复副本，连续输入约 10 秒检查一次。手动保存才新增草稿版本。':'当前连接没有暂存权限。','sub');
 const metrics=make(d,'div','','line');
 make(metrics,'span',preview?'离线演示':session.lab?'本机实验室':'MCP 组件','tag');
 make(metrics,'span',session.write?'可编辑':'只读','tag');
 make(metrics,'span',session.model==='optional'?'本地模型按需尝试':'内置轻量检索','tag');
 if(!session.recovery)return;
 if(!preview){
   const link=make(d,'p','正在检查服务…','sub');
   tool('workspace_status').then(v=>{
    const mode={running:'重排中',idle:'尚未推理',active:'上次重排成功',fallback:'上次推理失败，已回退'};
    link.textContent='服务已响应 · '+(v.engine?.mode==='optional'?(mode[v.engine.last]||'模型状态未知'):'内置检索，无需模型服务')
   }).catch(()=>{link.textContent='服务未响应。请保留本页，并先复制应急稿。';link.className='amber'})
 }
 const controls=make(d,'div','','line'),msg=make(d,'p','','sub');
 const area=make(d,'div');
 if(buffer&&dirty){
  btn(controls,'复制应急稿',async()=>{
   const text=[$('title').value,$('body').value,storyText(logDraft)].filter(Boolean).join('\n\n');
   try{await navigator.clipboard.writeText(text);msg.textContent='标题、正文和已有校对记录已复制。请粘贴到本机文件保存。'}
   catch{
    const rescue=make(d,'textarea','','candidate');rescue.value=text;rescue.readOnly=true;rescue.focus();rescue.select();msg.textContent='已在下方选中应急稿，请手动复制并在本机保存。'
   }
  },'bordered');
  btn(controls,'立即暂存',async()=>{msg.textContent=(await checkpoint())?'当前修改已暂存。':'暂存未确认，请保持窗口打开。';await page(0)},'bordered');
  btn(controls,'暂存并离开编辑',()=>busy(async()=>{
   if(await checkpoint()){show(active,draftKind);await pendingNotice();status('已留下可恢复副本。')}
   else msg.textContent='暂存未确认，继续保留当前修改。'
  }),'primary')
 }
 let version=0;
 async function page(cursor){
  const token=++version;
  try{
   const r=await tool('list_recovery',{cursor});
   if(version!==token)return;
   area.replaceChildren();
   if(!r.rows.length)make(area,'p','没有待恢复的副本。','sub');
   for(const row of r.rows){
    const b=btn(area,'',()=>detail(row),'card');
    make(b,'strong',row.title||'未命名'+labels[row.kind]);
    make(b,'small',labels[row.kind]+' · '+(row.item?'基于 v'+row.base:'新条目')+' · '+row.size+' 字符'+(row.slot===buffer?.slot?' · 当前编辑':''));
    make(b,'small',new Date(row.updated).toLocaleString('zh-CN'))
   }
   const line=make(area,'div','','line');
   if(cursor)btn(line,'上一页',()=>page(cursor-20),'bordered');
   if(r.next!=null)btn(line,'下一页',()=>page(r.next),'bordered')
  }catch{msg.textContent='读取失败，请重试。'}
 }
 async function detail(row){
  const token=++version;
  try{
   const c=await tool('read_recovery',{slot:row.slot});
   const head=c.item?await tool('read_draft',{item:c.item}):null;
   if(version!==token)return;
   area.replaceChildren();btn(area,'返回列表',()=>page(0),'bordered');
   make(area,'h3',c.title||'未命名'+labels[c.kind]);make(area,'pre',c.body||'（正文为空）');
   logSummary(area,storyEngine.parse(c.story));
   if(head)comparison(area,head.body,c.body);
   const conflict=head&&head.rev!==c.base;
   make(area,'p',conflict?'原条目已有新版本。此副本只能载入为独立新稿。':'载入后仍需手动保存。原副本会保留，确认新稿后可单独清理。','sub');
   if(dirty)make(area,'p','当前仍有修改。请先保存或暂存并离开编辑。','amber');
   const bar=make(area,'div','','line');
   btn(bar,conflict?'作为新条目载入':'载入编辑区',()=>busy(async()=>{
    if(dirty)return;
    const fresh=await tool('read_recovery',{slot:c.slot});
    if((head&&!conflict&&(await tool('read_draft',{item:c.item})).rev!==head.rev)||fresh.seq!==c.seq){msg.textContent='副本已经更新，请返回列表重新查看。';return}
    show(conflict?null:head,c.kind);
    $('title').value=c.title;$('body').value=c.body;logDraft=storyEngine.parse(c.story);
    edit();status('已恢复至编辑区，尚未保存为版本。')
   }),'primary').disabled=dirty;
   if(c.slot!==buffer?.slot)btn(bar,'移除此副本',()=>{
    const confirm=btn(area,'确认移除该副本',async()=>{
     confirm.disabled=true;
     try{await tool('discard_recovery',{slot:c.slot,seq:c.seq});await page(0);await pendingNotice()}
     catch{msg.textContent='副本可能已变化，请刷新后再试。'}
    },'bordered')
   },'bordered')
  }catch{msg.textContent='副本不可用或权限已变化，请重新查看列表。'}
 }
 return page(0)
}
$('protect').onclick=recoveryCenter;
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden'&&dirty)void checkpoint()});
window.addEventListener('online',()=>{if(dirty)void checkpoint()});
