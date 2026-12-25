// 同源本地测试宿主，只代理固定项目的工具调用。
const frame=document.querySelector('iframe');
const key=location.hash.slice(1);
window.addEventListener('message',async event=>{
 if(event.origin!==location.origin||event.source!==frame.contentWindow)return;
 const {method,id,params}=event.data||{};
 if(!id)return;
 const reply=payload=>frame.contentWindow.postMessage({jsonrpc:'2.0',id,...payload},location.origin);
 if(method==='ui/initialize')return reply({result:{protocolVersion:'2026-01-26',hostCapabilities:{},hostInfo:{name:'lab',version:'0.6.0'},hostContext:{}}});
 if(method!=='tools/call')return reply({error:{code:-32601,message:'Unsupported'}});
 try{
   const res=await fetch('/tool',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+key},body:JSON.stringify(params)});
   if(!res.ok)throw Error('HOST');reply({result:await res.json()})
 }catch{reply({error:{code:-32000,message:'Unavailable'}})}
});
if(!/^[0-9a-f]{64}$/.test(key))document.body.textContent='请复制终端中完整的本机测试地址。';
else frame.src='/editor';
