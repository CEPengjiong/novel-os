export const storyEngine:{
 parse(raw?:string):{day:number|null;flashback:boolean;changes:object[];clues:object[]};
 fold(rows:object[]):{people:object[];clues:object[];lastDay:object|null};
 check(prior:object,s:object,body:string,no:number):{type:string;message:string;source?:object}[];
 diff(a:string,b:string):{before:string;after:string;prefix:string;suffix:string};
};
