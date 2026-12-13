import {diameterCandidates} from './supply-fees.js';
import {resolveCostScopes} from './cost-scopes.js';

const compact=value=>String(value??'').normalize('NFKC').toLowerCase().replace(/\s/g,'');
const label='원인자부담금';
const isBurden=s=>/원인자.*부담|^(?:d+[.)])?(?:시설|급수|상수도)?분담금/.test(compact(s));
const work=/설치|교체|철거|이설|부설|전환|이전|시공/;
const automaticSizes=new Set([13,20,25,32,40,50,75]);

export function specialSupply(project){
 const text=compact([project.title,project.quantityFile,...project.lines.filter(l=>l.level>=2).map(l=>l.name)].join(' '));
 return /구경(?:확대|확장|증대|변경)|증경|증구경|확관|복합(?:건축물|건물|건축)|주상복합/.test(text);
}

// A fee uses the largest diameter. A burden uses the number of actual
// government meters in each diameter, never the number of installation jobs.
export function burdenMeterGroups(lines){
 const meters=resolveCostScopes(lines).filter(l=>!l.level&&!work.test(compact(l.name)));
 const byId=new Map(meters.map(l=>[l.id,l]));
 const {candidates,unresolved}=diameterCandidates({lines:meters});
 const counts=new Map();
 for(const m of candidates){
  const line=byId.get(m.id),qty=Number(line.qty);
  if(!Number.isSafeInteger(qty)||line.specError||line.quantityError||(line.factor??1)!==1||!Number.isInteger(m.diameter)){
   unresolved.push(m);continue;
  }
  counts.set(m.diameter,(counts.get(m.diameter)||0)+qty);
 }
 return {counts,uncertain:!!unresolved.length};
}

export function hasBurden(lines){
 return lines.some(l=>!l.level&&(isBurden(l.name)||isBurden(l.group)||isBurden(l.costScopeSource?.name)));
}

export function previewSupplyBurden(project,assemblyLibraries=[],{explicit=false,meterConflict=false}={}){
 const stop=message=>({canApply:false,rows:[],message});
 if(project.workType==='emergency'||/긴급|보수/.test(project.title||'')||project.lines.filter(l=>l.level>=2).length>1)
  return stop('단일 신규급수 공사에서만 적용합니다.');
 if(project.workType!=='new'&&!explicit)return stop('일반 신규급수 공사인지 확인하세요.');
 if(specialSupply(project))return stop('구경 확대·복합건축물은 별도 비용에서 직접 입력하세요.');
 if(project.estImport||project.contractorCopy||project.charges?.some(c=>c.estTotalScope))
  return stop('기존 EST 또는 업체 전달본은 원본 합산 범위를 유지합니다.');
 const scoped=resolveCostScopes(project.lines);
 if(hasBurden(scoped.filter(l=>!l.burdenDiameter))||project.charges?.some(c=>isBurden(c.name)))
  return stop('기존 원인자부담금을 유지합니다. 중복 추가하지 않습니다.');
 if(meterConflict)return {...stop('관급 계량기의 수량·구경을 확인한 뒤 내역서에서 원인자부담금을 계산하세요.'),pending:true};
 const {counts,uncertain}=burdenMeterGroups(scoped);
 if(uncertain||!counts.size)return {...stop('관급 수도미터의 구경과 개수를 확인하세요. 설치비와 보호함은 제외합니다.'),pending:true};
 const rates=new Map();
 for(const lib of assemblyLibraries)for(const item of lib.items||[]){
  if(compact(item.name)!=='분담금'||item.category!=='일위대가'||item.unit!=='개')continue;
  const match=compact(item.spec).match(/^(?:d|φ|ø|∅)?(\d+)(?:mm|a)?$/);
  if(!match)continue;
  const d=Number(match[1]);
  if(!automaticSizes.has(d))continue;
  if(!rates.has(d))rates.set(d,[]);
  rates.get(d).push(item);
 }
 const rows=[];
 for(const [diameter,qty] of [...counts].sort(([a],[b])=>a-b)){
  const size=[15,16].includes(diameter)?13:diameter;
  const options=rates.get(size)||[],rate=options[0];
  const valid=rate&&Number.isSafeInteger(rate.total)&&rate.total>0&&rate.expense===rate.total&&
   !rate.material&&!rate.labor&&!rate.other&&options.every(x=>x.code===rate.code&&x.total===rate.total);
  if(valid&&!Number.isSafeInteger(qty*rate.total))return stop('계량기 수량이 계산 범위를 벗어났습니다.');
  rows.push({diameter,qty,rate:valid?rate:null,size});
 }
 const total=rows.reduce((n,r)=>n+r.qty*(r.rate?.total||0),0);
 const manual=rows.some(r=>!r.rate);
 const detail=rows.map(r=>'D'+r.diameter+' '+r.qty+'개'+(r.rate?' × '+r.rate.total.toLocaleString('ko-KR')+'원'+(r.size!==r.diameter?' (Φ'+r.size+' 적용)':''):' · 단가 직접 입력')).join(' / ');
 return {canApply:true,rows,total,manual,message:detail+(total?' · '+(manual?'자동 계산분 ':'합계 ')+total.toLocaleString('ko-KR')+'원':'')};
}

export function applySupplyBurden(project,assemblyLibraries,options={}){
 const report=previewSupplyBurden(project,assemblyLibraries,options);
 if(!report.canApply)return {project:report.pending&&options.importing?{...project,burdenPending:report.message}:project,report};
 const old=project.lines.filter(l=>l.burdenDiameter);
 const lines=project.lines.filter(l=>!l.burdenDiameter&&!l.generatedBurdenGroup);
 lines.push({id:project.lines.find(l=>l.generatedBurdenGroup)?.id||crypto.randomUUID(),level:1,name:label,group:label,spec:'',unit:'',qty:0,factor:1,bucket:'fees',costScope:'fees',separateTail:true,status:'unmatched',rate:null,generatedBurdenGroup:true});
 for(const {diameter,qty,rate} of report.rows){
  const prev=old.find(l=>l.burdenDiameter===diameter);
  const line={id:prev?.id||crypto.randomUUID(),name:label,group:label,spec:'D'+diameter+'mm',unit:'개',qty,factor:1,bucket:'fees',bidPercent:100,bidMethod:'unit',burdenDiameter:diameter};
  if(rate){
   lines.push({...line,status:'confirmed',rate:structuredClone(rate),source:'관급 수도미터 D'+diameter+'mm · 추가 DB 분담금 '+rate.spec+' · '+rate.code});
  }else if(prev?.manualSeparate&&prev.rate?.manual){
   lines.push({...prev,qty});
  }else{
   lines.push({...line,status:'unmatched',manualSeparate:true,rate:null,source:'원인자부담금 단가 직접 입력 필요'});
  }
 }
 const next={...project,lines};
 delete next.burdenPending;
 return {project:next,report};
}

// Only link rows explicitly created by the user/import. Never synthesize
// amounts on opening an old project, or update a directly entered lump sum.
export function syncBurdenCounts(lines,warnings){
 const linked=lines.filter(l=>l.burdenDiameter);
 if(!linked.length)return;
 if(hasBurden(lines.filter(l=>!l.burdenDiameter)))warnings.push('자동 계산한 원인자부담금과 직접 입력한 부담금이 함께 있습니다. 중복 여부를 확인하세요.');
 const {counts,uncertain}=burdenMeterGroups(lines);
 const seen=new Set();
 for(const line of linked){
  const d=line.burdenDiameter;
  if(seen.has(d)||line.bucket!=='fees'||line.level||line.factor!==1||line.exclude)
   warnings.push('원인자부담금 D'+d+'의 중복·계상 구분을 확인하세요.');
  seen.add(d);
  line.qty=uncertain?null:counts.get(d)||0;
 }
 if(uncertain||[...counts.keys()].some(d=>!seen.has(d)))
  warnings.push('관급 계량기의 구경과 수량을 확인하고 원인자부담금을 다시 계산하세요.');
}

