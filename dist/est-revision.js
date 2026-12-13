// The signed amount and the rate on an EST closing sheet are historical facts.
// Reuse an adjustment only while the rows which produced it are unchanged.
const compact=s=>String(s??'').replace(/\s/g,'');
const percent=s=>{
 const v=compact(s).replaceAll(',','').replace(/%$/,'');
 return /^-?\d+(?:\.\d+)?$/.test(v)&&Number.isFinite(Number(v))?Number(v):null;
};
const priceFields=['labor','material','expense','other','total'];
const values=r=>priceFields.map(k=>r?.[k]??0);
const stamp=l=>JSON.stringify([l.qty,l.factor??1,l.bidPercent??100,l.bidMethod??'unit',l.bucket||'direct',
 l.status,l.calculationMode,l.surcharge?null:values(l.rate),values(l.manualAmounts),l.rate?.resourcePricing?.ready===false,
 l.estSource?.emptyCandidate&&l.qty==null?false:!!l.exclude]);
const chargeStamp=c=>JSON.stringify([c.base,c.rate,c.fixed,c.formula,c.link?.type,c.adjustment?.target,c.ruleSet]);
const detail=l=>!l.level;
export function markUnused(project,ids){
 const selected=new Set(ids);
 return {...project,lines:project.lines.map(l=>{
  if(!l.estSource?.emptyCandidate||l.qty!=null||l.level||l.estSource.amount?.total!==0)return l;
  if(selected.has(l.id))return {...l,exclude:true,estUnused:true};
  if(!l.estUnused)return l;
  const restored={...l,exclude:false};delete restored.estUnused;return restored;
 })};
}
export function sourceRows(rows){
 return rows.filter(r=>r.Name||r.Code||r.TC).map(r=>[r._record,r.Name||r.Code,r.Size,r.GN,r.Unite,r.TU,r.TC,r.NC,r.GC,r.JC]);
}
export function captureEstBasis(project,rawRows){
 const report=project.estImport;
 if(!report||report.modeVersion)return;
 const legacy=!rawRows;
 if(rawRows)report.originalDetails=sourceRows(rawRows);
 const rows=project.lines.filter(detail);
 let priorEdit=false;
 for(const l of rows){
  if(!l.estSource){priorEdit=true;continue;}
  const e=l.estSource;
  if(legacy&&l.qty==null&&e.missingReason?.includes('저장 금액 0원'))e.emptyCandidate=true;
  e.input=stamp(l);
 }
 if(legacy&&Number.isFinite(report.itemCount)&&report.itemCount!==rows.length)priorEdit=true;
 const originals=report.originalCostRows||[];
 for(const c of project.charges){
  if(!c.estSource||!['profit','management','safety','vat'].includes(c.key))continue;
  const src=originals.find(r=>compact(r.Name)===compact(c.name));
  if(legacy&&(!src||c.link||c.formula||c.ruleSet||c.base==='fixed'&&c.fixed!==src.Cost||c.base!=='fixed'&&c.rate!==percent(src.Youl)))continue;
  const standard=percent(src?.Biul),applied=percent(src?.Youl)??c.estSource.rate??c.rate;
  c.estWatch={count:rows.length,signature:chargeStamp(c),standard,applied};
 }
 report.modeVersion=1;
 if(priorEdit)project.estMode='revision';
}
export function editedEstLines(lines,count){
 let n=0;
 for(const l of lines){
  if(!detail(l))continue;
  n++;
  if(l.estSource?.input!==stamp(l))return true;
 }
 return n!==count;
}
export function estMode(project){
 if(!project.estImport)return null;
 if(project.estMode==='revision'||project.charges.some(c=>c.estRevised||c.estWatch&&c.estWatch.signature!==chargeStamp(c))||
    (project.estImport.modeVersion&&editedEstLines(project.lines,project.estImport.itemCount)))return 'revision';
 return 'source';
}
export function originalProfitRate(c){
 return c?.key==='profit'&&c.estWatch&&c.estWatch.signature===chargeStamp(c)?c.estWatch.applied:null;
}
export function profitAlert(c){
 if(!c||c.key!=='profit')return '';
 if(c.estUnresolved)return c.estUnresolved;
 const w=c.estWatch;
 const current=w&&w.signature===chargeStamp(c)?w.applied:c.rate;
 if(c.fixed<0||current<0)return '음수 이윤';
 const standard=w?.standard??c.estStandard;
 if(standard>0&&current>standard)return '기본율 초과 이윤';
 return '';
}
function revision(c){
 const {standard,applied,signature}=c.estWatch;
 const next={...c,estRevised:true,estStandard:standard};
 delete next.estWatch;
 // A new user decision (including an explicit fixed amount) takes precedence.
 if(signature!==chargeStamp(c)||c.link||c.formula||c.ruleSet)return next;
 const unresolved=message=>({...next,estUnresolved:message});
 if(c.key==='vat'){
  if(c.base==='fixed'&&c.estVatBase!=null&&c.rate===10){
   next.base='contractBeforeVat';delete next.fixed;delete next.estVatBase;
  }else if(c.base==='fixed'&&c.fixed)return unresolved('부가세 적용 기준 미확인');
  return next;
 }
 if(c.key==='profit'){
  const adjusted=c.base==='fixed'||c.adjustment||applied<0||(standard>0&&applied>standard);
  if(!adjusted)return next;
  const rate=standard>0?standard:c.adjustment?.original?.rate;
  if(!(rate>0&&rate<=100))return unresolved('기본 이윤율 미확인');
  next.base='profitBase';next.rate=rate;
  if(next.estSource?.signedAdjustment)next.estSource={...next.estSource,signedAdjustment:false};
 }else if(c.base==='fixed'&&c.fixed){
  const expression=compact(c.estSource.formula).replace(/[×xX]/g,'*');
  if(!(applied>0))return unresolved(c.name+' 요율 미확인');
  if(c.key==='management'&&/^D\*[\d.]+$/.test(expression)&&Math.abs(Number(expression.slice(2))-applied/100)<1e-12){
   next.base='net';next.rate=applied;
  }else if(c.key==='safety'){
   const m=expression.match(/^\(A\+\[?4\]?\)\*([\d.]+)(?:\*([\d.]+))?$/);
   if(!m||Math.abs(Number(m[1])-applied/100)>1e-12||!(Number(m[2]||1)>0))return unresolved('산업안전보건관리비 산식 미확인');
   next.base='laborMaterial';next.rate=applied;
   if(m[2])next.formula='(A + [4]) * R * '+m[2];
  }else return unresolved(c.name+' 산식 미확인');
 }else return next;
 delete next.adjustment;delete next.fixed;
 return next;
}
// A one-time round-down applies only to the input rows that were rounded.
// A deliberately linked target instead uses the live recalculation in calc.js.
export const roundingBasis=lines=>JSON.stringify(lines.filter(detail).map(l=>[l.id,stamp(l)]).sort());
export function revisionCharges(lines,charges,force=false){
 const rounded=charges.find(c=>c.key==='profit'&&!c.link&&c.adjustment?.inputBasis&&c.adjustment.original);
 if(rounded&&rounded.adjustment.inputBasis!==roundingBasis(lines)){
  charges=charges.map(c=>c===rounded?{...c.adjustment.original,roundingReleased:true}:c);
 }
 const tracked=charges.find(c=>c.estWatch);
 if(!tracked||(!force&&!editedEstLines(lines,tracked.estWatch.count)))return charges;
 return charges.map(c=>c.estWatch?revision(c):c);
}
export function beginEstRevision(project){
 if(!project.estImport)throw Error('EST 원본이 연결된 공사에서만 사용할 수 있습니다.');
 return {...project,estMode:'revision',ratesReviewed:false,charges:revisionCharges(project.lines,project.charges,true)};
}
