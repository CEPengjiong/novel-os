// 仅由离线演示构建器内联。这里的审批不连接本机数据库。
const preview=(()=>{
 const books=[{project:'a',name:'雨停之前'},{project:'b',name:'海上邮局'}];
 const copies={a:new Map(),b:new Map()};
 const data={a:[],b:[]};let project='a';
 function append(kind,title,body,approved=true){
   const x={item:Array.from(crypto.getRandomValues(new Uint8Array(16)),v=>v.toString(16).padStart(2,"0")).join(""),kind,approved:approved?1:null,history:[{title,body,decision:approved?'approve':null}]};
   data[project].push(x);return x
 }
 append('chapter','旧城来信','搬家那天，林苇在一只掉了漆的铁皮盒里找到了父亲最后一封信。信里只有一张空白车票。');
 append('chapter','没有终点的票','林苇把车票放在窗台上晾干。夕阳斜过来，纸背的水印浮出两个小字。西岑。谁在背面印下了这两个字？');
 append('chapter','雨季时刻表','周衡把时刻表从墙上取下来，把蓝布伞靠在门边。最末一行的墨色还没有干。\n\n“西岑站？那是我师父值的最后一班岗。”');
 const chapter=append('chapter','第七站台','从第七站台望出去，整座城都泡在雨里。',false);
 chapter.history.push({title:'第七站台',body:'雨下到第三天，站台尽头那盏坏了十七年的灯，亮了。\n\n林苇停下脚步。她来过这里很多次，知道从检票口到这盏灯，一共要走八十六步。今天她只走了七十九步。\n\n她回过头去数身后湿漉漉的脚印。\n\n“别数了。”\n\n周衡从候车室里探出半个身子，手里握着一把蓝布伞。他没有看她，目光越过她的肩膀，落在铁轨拐弯的地方。\n\n“车来了。”\n\n远处的雨幕慢慢分开。先是一束低垂的黄光，然后是两片生锈的挡板，最后，一列没有车窗的绿皮火车无声地滑进了第七站台。\n\n林苇伸手摸了摸口袋。那张空白车票烫得厉害。\n\n她把票抽出来，迎着灯光举高了些。纸上多了一行熟悉的字，最后一笔微微向上挑，像小时候父亲在她的作业本上签名那样。\n\n「小苇，这次换你来接我。」',decision:null});
 append('chapter','末班车','车门在她面前打开。车厢里，摆着一张她再熟悉不过的饭桌。',false);
 append('outline','第一卷 · 归途','林苇循着旧车票寻找失踪的父亲。抵达第七站台后，她第一次亲眼看见时刻表之外的列车。保留周衡隐瞒的那段往事。');
 append('person','林苇','旧城档案修复师。习惯数步子辨认距离，随身带着父亲留下的空白车票。');
 append('person','周衡','夜班值守员，常带一把蓝布伞。听得出每一列车驶入时的声音。');
 append('world','西岑站','旧线停运十七年。只有连续降雨三天，第七站台的信号灯才会亮起。');
 const record=(i,day,changes,clues)=>{data.a[i].history.at(-1).story=JSON.stringify({day,changes,clues})};
 record(0,1,[{name:'林苇',field:'身份',from:'',to:'档案修复师'},{name:'林苇',field:'物品·车票',from:'无',to:'空白车票'}],[{name:'车票上的字',action:'埋设',note:'父亲留下空白车票',due:4}]);
 record(1,2,[],[{name:'车票上的字',action:'推进',note:'纸背浮现西岑二字',due:4}]);
 record(2,3,[{name:'周衡',field:'物品·蓝布伞',from:'随身',to:'门边'}],[{name:'最后一班岗',action:'埋设',note:'周衡提到师父',due:9}]);
 record(3,3,[{name:'周衡',field:'物品·蓝布伞',from:'门边',to:'手中'}],[]);
 project='b';append('chapter','退回的信','清晨的第一艘船送来一袋没有邮戳的信件。每一封的收件人，都是今天值班的邮差。',false);
 append('world','浮动邮局','每周三在外海收取来信，星期日向岸上投递。');project='a';
 function row(x,rev=x.history.length){
   const v=x.history[rev-1];if(!v)throw Error('UNAVAILABLE');
   return {item:x.item,kind:x.kind,rev,approved:x.approved,...v}
 }
 function meta({body,story,...rest}){return rest}
 return {books,select:id=>{project=id},
 decide(v,op){
   const x=data[project].find(i=>i.item===v.item);
   if(v.rev!==x.history.length||!reviewable(row(x)))throw Error('CONFLICT');
   x.history.at(-1).decision=op;if(op==='approve')x.approved=v.rev
 },
 call(name,a){
   const cache=copies[project];
   const list=data[project],x=list.find(i=>i.item===a.item),n=a.cursor||0;
   switch(name){
    case 'workspace_status':return {...books.find(i=>i.project===project),write:true,recovery:true};
    case 'put_recovery':{
      const row={...a,base:a.expected,updated:Date.now(),size:Array.from(a.body).length};cache.set(a.slot,row);return row
    }
    case 'list_recovery':{
      const rows=[...cache.values()].reverse();return {rows:rows.slice(n,n+20),next:rows.length>n+20?n+20:null}
    }
    case 'read_recovery':if(!cache.has(a.slot))throw Error('UNAVAILABLE');return cache.get(a.slot);
    case 'discard_recovery':cache.delete(a.slot);return {closed:true};
    case 'list_items':return {items:list.slice(n,n+50).map(i=>meta(row(i)))};
    case 'read_draft':return row(x);
    case 'read_version':return row(x,a.rev);
    case 'list_versions':return {versions:x.history.map((_,j)=>meta(row(x,j+1))).reverse().slice(n,n+30)};
    case 'story_log':{
     const chapters=list.filter(i=>i.kind==='chapter');
     const stop=a.before?chapters.findIndex(i=>i.item===a.before):chapters.length;
     if(stop<0)throw Error('UNAVAILABLE');
     const docs=chapters.slice(0,stop).flatMap((i,k)=>i.approved?[{...row(i,i.approved),no:k+1}]:[]);
     return {...storyEngine.fold(docs),no:stop+1}
    }
    case 'save_draft':{
      storyEngine.parse(a.story);
      if(!a.title.trim()||!a.body.trim()||Array.from(a.body).length>100000)throw Error('INVALID');
      if(a.item&&x.history.length!==a.expected)throw Error('CONFLICT');
      if(x)x.history.push({title:a.title,body:a.body,decision:null});
      const v=x||append(a.kind,a.title,a.body,false);v.history.at(-1).story=a.story;cache.delete(a.slot);return {item:v.item,rev:v.history.length}
    }
    case 'chapter_memory':case 'search_hybrid':case 'get_context':{
      const limit=a.before?list.findIndex(i=>i.item===a.before&&i.kind==='chapter'):list.length;
      if(limit<0)throw Error('UNAVAILABLE');
      const canon=list.slice(0,limit).filter(i=>i.approved&&(!a.before||i.kind==='chapter')).map(i=>row(i,i.approved));
      const memory=()=>{
       const people=list.filter(i=>i.kind==='person'&&i.approved).map(i=>({item:i.item,name:row(i,i.approved).title}));
       const arr=canon.filter(v=>v.kind==='chapter').reverse();
       const chapters=arr.slice(n,n+8).map(v=>({item:v.item,rev:v.rev,title:v.title,ready:true,...smart.extract(v.body,people)}));
       return {chapters,next:n+8<arr.length?n+8:null}
      };
      if(name==='chapter_memory')return memory();
      const q=smart.vector(a.query);
      const hits=canon.flatMap(v=>{
        const text=v.title+'\n'+v.body,vec=smart.vector(text);
        const similarity=q.reduce((sum,x,i)=>sum+x*vec[i],0);
        const r=smart.rank(a.query,text,similarity);
        if(!r||a.mode==='literal'&&r.match!=='exact')return [];
        return [{item:v.item,rev:v.rev,title:v.title,offset:r.at,excerpt:r.excerpt,score:r.score,match:r.match}]
      }).sort((a,b)=>b.score-a.score).slice(0,8);
      const search={mode:a.mode||'hybrid',hits};
      return name==='get_context'?{chapters:memory().chapters.slice(0,3),search}:search
    }
    case 'search_canon':return {hits:list.filter(i=>i.approved).flatMap(i=>{
       const v=row(i,i.approved),text=v.title+'\n'+v.body,pos=text.indexOf(a.query);
       if(pos<0)return [];
       const offset=Array.from(text.slice(0,pos)).length;
       return [{item:i.item,rev:i.approved,title:v.title,offset,excerpt:Array.from(text).slice(Math.max(0,offset-24),offset+Array.from(a.query).length+40).join('')}]
    }).slice(0,8)};
    default:throw Error('INVALID')
   }
 }}
})();
