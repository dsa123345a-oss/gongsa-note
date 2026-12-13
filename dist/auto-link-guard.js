import {requestedHaul} from './haul-choice.js';
import {haulDefault,matchInput,wasteWork,specNorm,automaticRateMismatch,wasteMatchIssue} from './match-similarity.js';
import {sectionCaption} from './project-labels.js';
export const defaultTruck=rate=>/^덤프(?:트럭)?2\.5톤$/.test(specNorm(rate.spec));
import {pavingContexts,syncPavingMaterials,sectionValves,designRule,ruleMismatch} from './design-matching.js';
export function matchingInput(line){
 const rule=line.matchRule;
 if(rule?.spec!=null)return {...line,name:rule.name,spec:rule.spec,unit:rule.unit||line.unit};
 const haul=requestedHaul(line);
 return haul?{...line,spec:haul.spec}:matchInput(line);
}
export function mismatch(line,rate){
 const problem=ruleMismatch(line.matchRule,rate);if(problem)return problem;
 const haul=requestedHaul(line);
 if(haulDefault(line)&&!defaultTruck(rate))return '소운반 기본 덤프 2.5톤과 다름';
 if(haul?.km!=null&&(!rate.haulDistanceKm||haul.km!==rate.haulDistanceKm))return '중기운반 거리 불일치';
 return automaticRateMismatch(matchingInput(line),rate);
}
export function wasteContexts(project){
 const lines=project.lines||[],sections=lines.filter(l=>l.level>=2),files=new Set(lines.map(l=>l.sourceFile).filter(Boolean));
 const singleSite=sections.length<=1&&files.size<=1,projectText=singleSite?[project.title,project.location,project.quantityFile]:[],contexts=new Map();
 const valves=sectionValves(lines),paving=pavingContexts(lines);let section=null;
 for(const line of lines){
  if(line.level>=2)section=line;
  contexts.set(line.id,{valves:valves.get(line.id),paving:paving.get(line.id),section:section?[sectionCaption(section),section.location,String(section.sourceFile||'').split(/[\\/]/).at(-1)]:[],project:projectText});
 }
 return contexts;
}
export const withWasteContext=(line,contexts)=>({...line,wasteContext:contexts.get(line.id),matchRule:designRule(line,contexts.get(line.id)?.valves,contexts.get(line.id)?.paving)});


const candidate=l=>l.autoMatch?.before&&!l.autoMatch.reviewed&&!l.level&&!l.exclude&&!l.surcharge&&!l.deduction&&l.rate;
const fields=['name','spec','unit'];
function conflicts(project,partial){
 const lines=project.lines||[],bad=new Map();
 if(!lines.some(candidate))return bad;
 const contexts=wasteContexts(project);
 for(const l of lines){
  if(!candidate(l))continue;
  const saved=l.autoMatch.before,input={...saved,id:l.id,qty:l.qty};
  for(const k of ['sourceFile','group','location','specError','pavementDepthCm','asphaltTonnes','cutLength','sourceQty'])if(k in l)input[k]=l[k];
  // DB labels replace the source spelling on linking. Preserve subsequent user edits.
  const edited=fields.filter(k=>String(l[k]??'')!==String(l.rate[k]??'')&&l[k]!==saved[k]);
  const current=withWasteContext(input,contexts);
  let reason=edited.length?'연결 후 품명·규격·단위 변경':null;
  const kind=l.autoMatch.defaultWorkType||(/신규급수 낮은 단가/.test(l.autoMatch.reason)?'new':/긴급보수 높은 단가/.test(l.autoMatch.reason)?'emergency':null);
  if(!reason&&kind&&project.workType!=null&&project.workType!==kind&&!partial)reason='공사 종류 변경 · 중기운반 거리 재확인';
  if(!reason){
   const missing=wasteMatchIssue(matchingInput(current));
   // A line-only subtotal may have no title or other sections. Do not turn
   // an absent title into evidence against a previously verified address.
   if(partial&&wasteWork(current)&&missing==='폐기물 운반 지역 미확정')continue;
   reason=missing||mismatch(current,l.rate);
  }
  if(reason)bad.set(l,{reason,edited});
 }
 return bad;
}
export function incompatibleAutoLinks(project){return [...conflicts(project,false).keys()];}
export function guardedLines(project,partial=false){
 const bad=conflicts(project,partial);
 if(!bad.size)return syncPavingMaterials(project.lines);
 return syncPavingMaterials(project.lines.map(l=>{
  const stale=bad.get(l);if(!stale)return l;
  const before=l.autoMatch.before;
  const row={...l,autoRepair:{name:l.rate.name,spec:l.rate.spec,source:l.rate.source,reason:stale.reason},
   rate:null,status:'unmatched',factor:before.factor??1};
  for(const k of fields)if(!stale.edited.includes(k))row[k]=before[k];
  delete row.originalExpenseRate;delete row.autoMatch;delete row.proposed;
  return row;
 }));
}
export function resetIncompatibleAutoLinks(project){return structuredClone({...project,lines:guardedLines(project)});}
