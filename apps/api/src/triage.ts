import {services,type Analysis,type Incident,type ServiceId} from '../../../packages/domain/src/index.ts';
export interface ReportInput {title:string;description:string;address:string;lat:number;lng:number;service?:ServiceId}
const vocabulary: Record<ServiceId,string[]> = {
 waste:['мусор','свалк','отход','қоқыс','контейнер'],cleaning:['подмест','снег','лёд','қар','уборк','тазалау'],
 lighting:['фонар','освещ','шам','жарық'],roads:['асфальт','яма','тротуар','жол','бордюр'],
 greenery:['дерев','газон','полив','ағаш','көгал'],amenities:['скамей','качел','площадк','орындық'],
 water:['водопровод','утечк','канализац','труб','су құбыр'],drainage:['арык','арық','ливнев','ливнёв','подтоп','затоп','су бас'],
 heating:['отоплен','теплосет','котель','жылу'],housing:['подъезд','лифт','крыша','шатыр'],
 transport:['автобус','остановк','аялдама'],traffic:['светофор','разметк','дорожный знак','бағдаршам']
};
export function distanceMeters(a:{lat:number;lng:number},b:{lat:number;lng:number}) {
 const rad=Math.PI/180,dlat=(b.lat-a.lat)*rad,dlng=(b.lng-a.lng)*rad;
 const value=Math.sin(dlat/2)**2+Math.cos(a.lat*rad)*Math.cos(b.lat*rad)*Math.sin(dlng/2)**2;
 return 6371000*2*Math.atan2(Math.sqrt(value),Math.sqrt(1-value));
}
export function triage(input: ReportInput, incidents: Incident[], now=Date.now()): Analysis {
 const text=(input.title+' '+input.description).toLocaleLowerCase();
 const matches=Object.entries(vocabulary).map(([service,words])=>({service:service as ServiceId,words:words.filter(word=>text.includes(word))})).sort((a,b)=>b.words.length-a.words.length);
 const hit=matches[0];
 const service=hit.words.length ? hit.service : input.service || 'amenities';
 const critical=/пожар|өрт|искрит|обрыв провода|ток соқ/.test(text);
 const high=/подтоп|затоп|су бас|школ|мектеп|утечк|открытый люк/.test(text);
 const duplicates=incidents.filter(incident=>incident.status==='open' && incident.service===service && now-Date.parse(incident.createdAt)<=72*3600*1000 && now>=Date.parse(incident.createdAt) && distanceMeters(input,incident)<=250)
 .map(incident=>({incidentId:incident.id,score:Math.round((0.65+0.3*(1-distanceMeters(input,incident)/250))*100)/100,reason:`Та же категория, расстояние около ${Math.round(distanceMeters(input,incident))} м, событие за последние 72 часа. Содержание и адрес должен проверить оператор.`})).sort((a,b)=>b.score-a.score).slice(0,3);
 const name=services.find(item=>item.id===service)!.name;
 return {provider:'rules',service,priority:critical?'critical':high?'high':'normal',reason:hit.words.length?`Демо-анализ по правилам: слова «${hit.words.join('», «')}» соответствуют категории «${name}». Решение подтверждает оператор.`:`Демо-анализ по правилам: явные признаки не найдены; использована ${input.service?'указанная категория':'общая категория благоустройства'}. Требуется проверка оператором.`,duplicates};
}
