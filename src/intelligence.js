// 纯本地基线。浏览器演示与 Node 复用相同的编码、分数和摘录规则。
// 概念维独立于带符号的字词哈希维；改变词表或算法必须更换 model。
export const smart=(()=>{
 const groups=[
  '信件 来信 书信 信封 邮件 寄信 一封信 信纸','火车 列车 铁路 铁轨 车厢 绿皮车','站台 月台 车站 候车室 检票口',
  '票据 车票 船票 票根 乘车凭证','父亲 爸爸 爹爹 家父 老爸','母亲 妈妈 娘亲 家母 老妈','失踪 失联 下落不明 杳无音信 音讯全无 不知所踪',
  '雨伞 布伞 撑伞 油纸伞 折叠伞','雨水 下雨 降雨 暴雨 大雨 雨天 雨幕 雨季','死亡 身亡 丧生 遇难 死去 断气 殒命',
  '受伤 负伤 伤口 流血 鲜血 包扎','逃跑 出逃 逃离 逃走 逃脱 逃亡','追赶 追捕 追踪 追击 追杀',
  '告别 道别 分离 分别 离别 辞行','回归 回来 归来 返回 归途 返程','相逢 重逢 相见 遇见 碰见 邂逅',
  '背叛 叛变 倒戈 出卖 反叛','欺骗 谎言 撒谎 骗人 说谎','隐瞒 隐藏 秘密 隐情 保密','愤怒 生气 怒火 发怒 恼怒',
  '恐惧 害怕 胆怯 惊恐 畏惧','悲伤 伤心 哭泣 流泪 眼泪 难过','开心 高兴 愉快 喜悦 欢喜','约定 承诺 誓言 答应 许诺',
  '战斗 交锋 打斗 决斗 激战','兵器 武器 刀剑 长剑 匕首','钱财 钱袋 银两 现金 金币 货币','失忆 记忆遗失 忘记 遗忘',
  '发现 找到 寻获 找着 察觉','丢失 遗失 弄丢 失去','交给 递给 交付 赠送 转交','启程 出发 动身 上路 离开','到达 抵达 赶到 来到',
  '船只 船舶 渡轮 轮船 航船 渔船','码头 港口 渡口 港湾','夜晚 黑夜 夜里 深夜 午夜 夜间','日出 清晨 黎明 破晓 拂晓',
  '钥匙 钥匙串 门锁 开锁 解锁','家乡 故乡 老家 故土','档案 卷宗 记录 文档','疑问 谜团 疑点 疑惑','救助 救下 营救 救援 获救'
 ].map(s=>s.split(' '));
 const dim=576,model='nos-zh-lexical-03a';
 const norm=s=>s.normalize('NFKC').toLowerCase();
 const cut=(s,n)=>Array.from(s).slice(0,n).join('');
 function concepts(s){
  const ids=[];
  groups.forEach((g,i)=>{if(g.some(w=>s.includes(w)))ids.push(i)});
  return ids
 }
 function vector(text){
  const s=norm(text),v=new Float32Array(dim),chars=Array.from(s);
  for(const c of concepts(s))v[c]=4;
  function add(h,w){h=Math.imul(h^(h>>>16),0x45d9f3b);h^=h>>>16;v[64+(h&511)]+=h<0?-w:w}
  let prev=0;
  for(const c of chars){
   if(/[\s\p{P}]/u.test(c)){prev=0;continue}
   const n=c.codePointAt(0);
   add(n,.45);if(prev)add(Math.imul(prev,1000003)^n,1);prev=n
  }
  let len=0;
  for(let i=64;i<dim;i++)v[i]=Math.sign(v[i])*Math.log1p(Math.abs(v[i]));
  for(const n of v)len+=n*n;
  if(!len){v[63]=1;return v}
  len=Math.sqrt(len);for(let i=0;i<dim;i++)v[i]/=len;
  return v
 }
 // 候选重排用未哈希的词组复核，抑制碰撞。精确命中优先，返回原文中的真实位置。
 function rank(query,text,similarity){
  const q=norm(query),s=norm(text),chars=Array.from(q);
  const literal=text.indexOf(query),terms=new Set();
  for(let i=1;i<chars.length;i++)terms.add(chars[i-1]+chars[i]);
  if(chars.length===1)terms.add(chars[0]);
  const matches=[...terms].filter(t=>s.includes(t));
  const tags=concepts(q);
  const synonyms=tags.map(n=>groups[n].find(x=>s.includes(x))).filter(Boolean);
  const coverage=matches.length/Math.max(1,terms.size);
  if(literal<0&&!synonyms.length&&coverage<.45&&!s.includes(q))return null;
  const anchor=literal>=0?literal:Math.max(0,text.indexOf(synonyms[0]||matches[0]||query));
  const at=Array.from(text.slice(0,anchor)).length;
  const excerpt=Array.from(text).slice(Math.max(0,at-32),at+chars.length+54).join('');
  const score=(literal>=0?4:0)+coverage+1.4*synonyms.length/Math.max(1,tags.length)+Math.max(0,similarity);
  return {score,at,excerpt,match:literal>=0?'exact':synonyms.length?'concept':'partial'}
 }
 const rules=[
  ['转交',/递给|交给|转交|赠送/],['发现',/发现|找到|看见|察觉|寻获/],
  ['移动',/走进|离开|出发|前往|抵达|来到|返回|赶到/],['持有',/握着|拿着|带着|揣着|收起|放在|取下/],
  ['受伤',/受伤|流血|负伤/],['承诺',/答应|保证|承诺|发誓/],['失去',/丢失|失去|遗失/]
 ];
 function extract(body,names){
  const lines=(body.match(/[^。！？!?\n]+[。！？!?]?/gu)||[]).map(x=>x.trim()).filter(Boolean);
  const start=lines[0]||body.trim(),end=lines.at(-1)||start;
  const ending=Array.from(end).slice(-128).join('');
  const threads=[],events=[];
  for(const line of lines){
   if(threads.length<5&&/[？?]|谜团|未解|下落不明|不知所踪|为何|究竟/.test(line))threads.push(cut(line,100));
   if(events.length>=12)continue;
   const evidence=cut(line,150);
   const who=names.filter(x=>evidence.includes(x.name)).sort((a,b)=>evidence.indexOf(a.name)-evidence.indexOf(b.name)||b.name.length-a.name.length)[0];
   if(!who)continue;
   const action=rules.find(([,re])=>re.test(evidence.slice(evidence.indexOf(who.name)+who.name.length)));
   if(action)events.push({subject:who.item,name:who.name,predicate:action[0],evidence})
  }
  const middle=lines.length>3?lines.slice(1,-1).find(l=>rules.some(([,r])=>r.test(l))):null;
  return {summary:cut(start,100)+(middle?' … '+cut(middle,70):''),ending,threads:[...new Set(threads)],events}
 }
 return {dim,model,vector,rank,extract}
})();
