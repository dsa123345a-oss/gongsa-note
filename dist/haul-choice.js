import {nameNorm, specNorm} from './match-similarity.js';

// Transport distance is stored in CostMainDat detail text, outside the title's specification.
const distance=/\b(?:l\s*=\s*)?(\d+(?:\.\d+)?)\s*km(?!\s*\/|[a-z])/ig;
export const isEquipmentHaul=row=>nameNorm(row.name)==='중기운반';
export function requestedHaul(line){
 if(!isEquipmentHaul(line))return null;
 const text=String(line.spec||'').normalize('NFKC');
 const matches=[...text.matchAll(distance)];
 const spec=text.replace(distance,'').replace(/\(\s*\)|^[,\s]+|[,\s]+$/g,'').trim();
 return {spec,km:matches.length===1?Number(matches[0][1]):matches.length?-1:null};
}

export function equipmentDistances(library){
 const result=new Map();
 if(!library.items.some(isEquipmentHaul))return result;
 for(const table of library.tables||[]){
  if(!/^CostMainDat(?:\.dat)?$/i.test(table.name))continue;
  let code='';
  for(const row of table.rows||[]){
   if(row.TitleCode)code=row.TitleCode;
   if(!code)continue;
   const text=String(row.LineData||'').normalize('NFKC').replace(/[\x00-\x1f]/g,'');
   const m=text.match(/^\s*L\s*=\s*(\d+(?:\.\d+)?)\s*km(?![a-z/])/i);
   if(!m)continue;
   const km=Number(m[1]);
   result.set(code,result.has(code)&&result.get(code)!==km?null:km);
  }
 }
 return result;
}

// Only the local 4.5 t pair has an approved default. Other machines, additional
// distances and unknown project kinds need an explicit selection.
export function defaultEquipmentHaul(pool,kind,pricer){
 if(!['new','emergency'].includes(kind)||!pricer)return null;
 const choices=pool.filter(r=>isEquipmentHaul(r.item)&&specNorm(r.item.spec)==='덤프트럭4.5톤');
 if(choices.length!==2||choices[0].item.source!==choices[1].item.source||
    choices.map(r=>r.km).sort().join(',')!=='25,35')return null;
 const costs=choices.map(r=>pricer.reprice(r.item));
 if(costs.some(c=>!c.ready||!(c.rate.total>0))||costs[0].rate.total===costs[1].rate.total)return null;
 const lower=costs[0].rate.total<costs[1].rate.total?0:1;
 return choices[kind==='new'?lower:1-lower];
}
