// 只接收已通过 project、branch、访问、版本、角色与时间过滤的候选。ID 为 chunk 主键。
export interface LocalModels {
  modelId:string;
  embed(texts:string[]): Promise<Float32Array[]>;
  rerank(query:string, passages:string[]):Promise<number[]>;
}
export function cosine(x:Float32Array,y:Float32Array){
  if(x.length!==y.length)throw Error('DIMENSION');
  let a=0,b=0,c=0;
  for(let i=0;i<x.length;i++){a+=x[i]*x[i];b+=y[i]*y[i];c+=x[i]*y[i]}
  const result=c/Math.sqrt(a*b);
  if(!Number.isFinite(result))throw Error('INVALID_VECTOR');
  return result
}
export function rrf(...lists:number[][]){
  const scores=new Map<number,number>();
  for(const list of lists)Array.from(new Set(list)).forEach((id,i)=>scores.set(id,(scores.get(id)??0)+1/(61+i)));
  return [...scores.keys()].sort((a,b)=>scores.get(b)!-scores.get(a)!||a-b).slice(0,24)
}
export async function rerank(query:string, ids:number[], allowed:Map<number,string>, model:LocalModels){
  const keys=ids.filter(x=>allowed.has(x));
  if(!keys.length)return [];
  const values=await model.rerank(query,keys.map(x=>allowed.get(x)!));
  if(values.length!==keys.length||!values.every(Number.isFinite))throw Error('BAD_RANK');
  return keys.map((id,i)=>({id,score:values[i]})).sort((a,b)=>b.score-a.score).slice(0,8)
}
