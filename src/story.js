// 纯函数在 Node 与离线写作台中共用。所有记录均为作者填写。
export const storyEngine=(()=>{
 const fields=['身份','关系','能力','物品','状态','地点'];
 const steps=['埋设','推进','回收'];
 const empty=()=>({day:null,flashback:false,changes:[],clues:[]});
 function parse(raw){
  function valid(v){if(!v)throw Error('INVALID')}
  function obj(x,keys){valid(x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).every(k=>keys.includes(k)))}
  function text(s,n,optional=false){
   valid(typeof s==='string'&&s.length<=n&&s.isWellFormed()&&!/[\x00-\x1f\x7f]/.test(s)&&(optional||s.trim()));
   return s.trim()
  }
  const day=v=>v===null||(Number.isSafeInteger(v)&&v>0&&v<=1000000);
  let x;
  try{x=JSON.parse(raw??'{}')}catch{throw Error('INVALID')}
  obj(x,Object.keys(empty()));x={...empty(),...x};
  valid(day(x.day)&&typeof x.flashback==='boolean');
  const keys=new Set();
  for(const a of [x.changes,x.clues])valid(Array.isArray(a)&&a.length<=32);
  for(const c of x.changes){
   obj(c,['name','field','from','to']);c.name=text(c.name,48);c.field=text(c.field,60);
   valid(fields.includes(c.field.split('·')[0]));c.from=text(c.from,100,true);c.to=text(c.to,100);
   const key=JSON.stringify([c.name,c.field]);valid(!keys.has(key));keys.add(key)
  }
  for(const c of x.clues){
   obj(c,['name','action','note','due']);c.name=text(c.name,64);c.note=text(c.note,180);
   valid(steps.includes(c.action)&&day(c.due)&&!keys.has(c.name));keys.add(c.name)
  }
  valid(JSON.stringify(x).length<=24000);return x
 }
 function fold(rows){
  const people=new Map(),clues=new Map(),alerts=[];
  let lastDay=null;
  for(const r of rows){
   const s=parse(r.story),src={item:r.item,title:r.title,rev:r.rev,no:r.no};
   if(!s.flashback&&s.day!=null)lastDay={...src,day:s.day};
   for(const c of s.changes)people.set(JSON.stringify([c.name,c.field]),{...src,...c});
   for(const c of s.clues){
    const old=clues.get(c.name);
    clues.set(c.name,{...src,...c,due:c.action==='回收'?null:c.due??old?.due??null,first:old?.first??r.no})
   }
  }
  return {people:[...people.values()],clues:[...clues.values()],lastDay}
 }
 function check(prior,s,body,no){
  const warnings=[];
  const add=(type,message,source)=>warnings.push({type,message,source});
  if(!s.flashback&&s.day&&prior.lastDay&&s.day<prior.lastDay.day)
   add('时间倒退','本章第 '+s.day+' 日，前文已到第 '+prior.lastDay.day+' 日。若为回忆，请注明倒叙。',prior.lastDay);
  for(const c of s.changes){
   const old=prior.people.find(v=>v.name===c.name&&v.field===c.field);
   if(old&&c.from&&old.to!==c.from)add('状态不符',c.name+'的'+c.field+'原为「'+old.to+'」，本章填的是「'+c.from+'」。',old);
   if(!body.includes(c.name))add('核对称谓',c.name+'未在本章正文中以此姓名出现。',old)
  }
  for(const c of s.clues){
   const old=prior.clues.find(v=>v.name===c.name);
   if(!old&&c.action!=='埋设')add('缺少铺垫','「'+c.name+'」没有更早的埋设记录。');
   if(old&&(old.action==='回收'||c.action==='埋设'))add('伏笔重复','「'+c.name+'」前文已'+old.action+'。',old);
   if(c.action!=='回收'&&c.due&&c.due<no)add('期限已过','「'+c.name+'」的计划章早于本章。',old)
  }
  for(const c of prior.clues){
   if(c.action==='回收'||s.clues.some(x=>x.name===c.name))continue;
   if(c.due&&no>=c.due)add(no>c.due?'伏笔逾期':'本章到期','「'+c.name+'」计划在第 '+c.due+' 章回收。',c);
   else if(no-c.no>=10)add('久未推进','「'+c.name+'」已有 '+(no-c.no)+' 章未推进。',c)
  }
  for(const p of prior.people){
   if(s.changes.some(c=>c.name===p.name&&c.field===p.field))continue;
   const verbs={'死亡':'开口|说道|跑向|走进|站起','昏迷':'开口|说道|跑向|走进|站起','失明':'看清|看见|盯着','失声':'开口|喊道|说道','瘫痪':'奔跑|跑向|站起'};
   const re=Object.hasOwn(verbs,p.to)&&p.field==='状态'?verbs[p.to]:null;
   if(re&&body.split(p.name).slice(1).some(t=>new RegExp('^[^。！？\\n]{0,10}('+re+')').test(t)))
    add('行为待核',p.name+'上次记录为「'+p.to+'」，本章出现可能冲突的动作。请核对主语和时间。',p)
  }
  return warnings
 }
 function diff(a,b){
  const x=Array.from(a),y=Array.from(b);let i=0,j=0;
  while(i<x.length&&i<y.length&&x[i]===y[i])i++;
  while(j<x.length-i&&j<y.length-i&&x[x.length-j-1]===y[y.length-j-1])j++;
  return {before:x.slice(i,x.length-j).join(''),after:y.slice(i,y.length-j).join(''),prefix:x.slice(Math.max(0,i-22),i).join(''),suffix:x.slice(x.length-j,x.length-j+22).join('')}
 }
 return {parse,empty,fold,check,diff,fields,steps}
})();
