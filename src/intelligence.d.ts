export type EventHint={subject:string;name:string;predicate:string;evidence:string};
export const smart:{
 dim:number;model:string;vector:(text:string)=>Float32Array;
 rank:(query:string,text:string,similarity:number)=>null|{score:number;at:number;excerpt:string;match:string};
 extract:(body:string,names:{item:string;name:string}[])=>{summary:string;ending:string;threads:string[];events:EventHint[]};
};
