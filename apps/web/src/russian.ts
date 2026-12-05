/** Russian noun agreement for whole-number interface counters. */
export function ruPlural(count:number,one:string,few:string,many:string):string {
 const n=Math.abs(Math.trunc(count));
 if(n%100>=11&&n%100<=14)return many;
 if(n%10===1)return one;
 if(n%10>=2&&n%10<=4)return few;
 return many;
}
export function ruCount(count:number,one:string,few:string,many:string):string {
 return `${count} ${ruPlural(count,one,few,many)}`;
}
