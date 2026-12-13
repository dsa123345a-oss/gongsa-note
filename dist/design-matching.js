import {quantityRule} from './quantity-matching.js';
import {legacyRule} from './legacy-matching.js';
import {nameNorm,specNorm} from './match-similarity.js';
import {unitNorm,truncateProduct} from './calc.js';

// The historical P × S × V form stores width, length and depth on this row.
// Verify the calculated volume before treating an area label as a unit typo.
export function pavementDepth(row,quantity){
 const formula=String(quantity?.formula||'').replace(/[=\s$]/g,'').toUpperCase();
 const n=row.index;
 const product='P'+n+'*S'+n+'*V'+n;
 if(formula!==product&&formula!=='ROUNDDOWN('+product+',1)')return null;
 const [width,length,depth]=['P','S','V'].map(k=>row.cells[k]?.value);
 if(![width,length,depth].every(v=>Number.isFinite(v)&&v>0))return null;
 if(formula===product)return Number.isFinite(quantity.value)&&Math.abs(width*length*depth-quantity.value)<1e-9?depth*100:null;
 return truncateProduct(width,length,depth,10)/10===quantity.value?depth*100:null;
}

export function sectionValves(lines){
 const groups=new Map(),byLine=new Map();
 let section='';
 for(const l of lines){
  if(l.level>=2)section=l.id;
  const key=section||l.sourceFile||'single';
  if(!groups.has(key))groups.set(key,new Set());
  const sizes=groups.get(key);
  byLine.set(l.id,sizes);
  if(l.exclude||l.level||l.qty===0||l.surcharge||['both','vertical'].includes(l.calculationMode))continue;
  if(!/^(?:소프트)?제수(?:밸브|변)(?:나사식|플랜지식?|부설및접합(?:인력|기계)?|설치)?$/.test(nameNorm(l.name)))continue;
  const size=specNorm(l.spec).match(/^(?:\(?인력:|\(?기계:)?(?:d|φ|ø)?(\d+)(?:mm|a)?(?:\)|,표준형)?$/);
  sizes.add(size&&!l.specError?Number(size[1]):null);
 }
 return byLine;
}
const volume=unit=>unitNorm(unit).replace(/당$/,'')==='m3';
// Evaluate the whole section before selecting a recipe. Haul is often
// below the paving row. Digging equipment is not a transport charge.
export function pavingContexts(lines){
 const groups=new Map(),byId=new Map();
 let section;
 for(const l of lines){
  if(l.level>=2)section=l.id;
  const key=section||l.sourceFile||'single';
  if(!groups.has(key))groups.set(key,{haul:false,unknown:false,otherPour:false,manual:false,scope:!!section||!!l.sourceFile});
  const g=groups.get(key);byId.set(l.id,g);
  if(l.level||l.exclude||l.surcharge||l.deduction||['vertical','both'].includes(l.calculationMode)||(l.bucket||'direct')!=='direct')continue;
  const n=nameNorm(l.name);
  if((l.qty!==0||l.quantityError)&&(/이탈방지압륜/.test(n)||n==='kp접합부속'&&/이탈/.test(l.spec)))
   g.restraints=(g.restraints||0)+1;
  if(n==='중기운반'){
   if(l.qty==null||!Number.isFinite(Number(l.qty)))g.unknown=true;
   else if(l.qty>0)g.haul=true;
  }
  if(!(l.qty>0))continue;
  if(n==='무근콘크리트'&&specNorm(l.spec)==='인력비빔'&&l.status==='confirmed'&&l.rate?.material>0&&l.rate?.labor>0)g.manual=true;
  if(/타설|레미콘치기|콘크리트포장인력포설/.test(n))g.otherPour=true;
 }
 return byId;
}

const readyMixMaterial=l=>/^레미콘(?:t=?(?:15|20)cm)?$/.test(nameNorm(l.name));
export function syncPavingMaterials(lines){
 if(!lines.some(l=>l.pavingExcluded||l.sourceFile&&readyMixMaterial(l)))return lines;
 const map=pavingContexts(lines);
 return lines.map(l=>{
  if(!l.pavingExcluded&&(!l.sourceFile||l.exclude||!readyMixMaterial(l)))return l;
  const g=map.get(l.id);
  const applies=g?.manual&&!g.haul&&!g.unknown&&!g.otherPour&&readyMixMaterial(l)&&l.qty>0&&
   !l.level&&!l.deduction&&(l.bucket||'direct')==='direct'&&/자재|재료/.test(l.group||'');
  if(applies)return {...l,exclude:true,pavingExcluded:true};
  if(!l.pavingExcluded)return l;
  const restored={...l,exclude:false};delete restored.pavingExcluded;return restored;
 });
}

export function designRule(line,sizes,paving){
 if(line.specError||line.dbReference?.state==='linked')return null;
 const name=nameNorm(line.name),spec=String(line.spec||'').normalize('NFKC').replace(/\s/g,'').toLowerCase();
 if(name==='kp접합부속'&&spec==='d80/이탈방지'&&/자재|재료/.test(line.group||'')){
  if(paving?.restraints!==1)return {problem:'같은 공구 이탈방지압륜 중복 여부 확인 필요'};
  return {name:'이탈방지압륜(KP부속)',spec:'D80mm',category:'자재',type:'kpRing',reason:'KP D80 이탈방지 · 공구 내 압륜 중복 없음'};
 }
 const legacy=quantityRule(line)||legacyRule(line,name,spec);
 if(legacy)return legacy;
 const regularBreak=/^콘크리트(?:포장)?깨기$/.test(name)&&spec==='일반구간';
 const pave=name==='콘크리트포장'&&/^(?:|일반구간|인력|인력비빔|(?:b-?type,?)?(?:t=?)?(?:10|15|20)(?:cm)?)$/.test(spec);
 if(paving&&(paving.scope||paving.haul||regularBreak)&&(pave||regularBreak)){
  if(!paving.haul&&paving.unknown)return {problem:'같은 공구의 중기운반 수량 확인 필요'};
  if(pave&&(spec==='인력비빔'&&paving.haul||/^b-?type/.test(spec)&&!paving.haul))
   return {problem:'포장 방식 표기와 중기운반 내역이 달라 직접 확인 필요'};
  const depth=line.pavementDepthCm;
  if(!volume(line.unit)&&!(pave&&unitNorm(line.unit)==='m2'&&[15,20].includes(depth)&&line.qty===line.sourceQty))
   return {problem:'포장 수량이 면적인지 부피인지 확인 필요'};
  if(pave&&depth!=null&&![10,15,20].includes(depth))return {problem:'포장 수식의 두께 확인 필요'};
  const [target,size,type]=regularBreak?
   (paving.haul?['콘크리트포장깨기','대형브레이커+0.2㎥','breaker']:['무근콘크리트깨기','인력','manualBreak']):
   (paving.haul?['콘크리트포장(인력포설)','B-Type, t=20cm','pavement']:['무근콘크리트','인력비빔','manualMix']);
  return {type,name:target,spec:size,unit:'㎥',reason:'같은 공구 중기운반 '+(paving.haul?'있음':'없음')+' · '+target+' '+size+' · 부피 수량 유지'};
 }
 if(name==='레미콘'&&spec==='25-21-09'&&volume(line.unit))
  return {name:'레미콘',spec:'25-21-08',unit:'㎥',reason:'레미콘 25-21-09 → 25-21-08 표기 보정',type:'readyMix'};
 if(name==='pe이형관접합'&&specNorm(spec)==='d32'&&!/자재|재료/.test(line.group||''))
  return {name:'PE 이형관 접합',spec:'D30',reason:'PE 이형관접합 D32 → D30 일위 적용',type:'peJoint'};
 if(['나사식접합','pe관접합및부설'].includes(name)&&specNorm(spec)==='d30'&&!/자재|재료/.test(line.group||''))
  return {name:name==='나사식접합'?'나사식접합':'PE관 접합및부설',spec:'D32',reason:'D30 → D32 지정 접합 일위 적용',type:'joint32'};
 if(name==='앵글밸브교체자재포함'&&/^d\d+$/.test(specNorm(spec)))
  return {name:'앵글밸브 교체',spec:line.spec,reason:'작업비와 자재비를 포함한 앵글밸브 교체 일위',type:'angle'};
 if(name==='폐기물상차'&&/^인력\(?100%\)?$/.test(spec))return {name:line.name,spec:'인력',reason:'인력 100% 상차',type:'manualLoad'};
 if(name==='frp제수밸브보호통'&&/^(?:-|—)?$/.test(spec)){
  if(sizes?.size===0)return {name:'FRP 제수밸브보호통',spec:'80~150',category:'자재',type:'housing',reason:'공구 내 제수밸브 구경 없음 · 기본 보호통 80~150'};
  const size=sizes?.size===1?[...sizes][0]:null;
  const range=(size>=20&&size<=50||size>=80&&size<=150)?'80~150':size>=200&&size<=250?'200~250':'';
  if(!range)return {problem:'같은 공구의 제수밸브 구경을 하나로 확인할 수 없음'};
  return {name:'FRP 제수밸브보호통',spec:range,reason:'같은 공구 제수밸브 D'+size+' 기준 '+range,type:'housing'};
 }
 if(/^(?:콘크리트포장|콘크리트포장인력포설)$/.test(name)){
  const cm=spec.match(/^(?:b-?type,?)?t=?(10|15|20)cm$/)?.[1];
  if(!cm)return null;
  const area=unitNorm(line.unit)==='m2',depth=line.pavementDepthCm;
  if(area&&(![15,20].includes(depth)||line.qty!==line.sourceQty))return {problem:'포장 수량이 면적인지 부피인지 확인 필요'};
  if(!area&&!volume(line.unit))return null;
  if(depth!=null&&![10,15,20].includes(depth))return {problem:'포장 수식의 두께 확인 필요'};
  return {name:'콘크리트포장(인력포설)',spec:'B-Type, t=20cm',unit:'㎥',type:'pavement',
   reason:'표기 '+cm+'cm'+(depth!=null?' · 수식 '+depth+'cm':'')+' · 10·15·20cm 공통 인력포설 단가 · 부피 수량 유지'};
 }
 return null;
}

export function ruleMismatch(rule,rate){
 if(!rule)return '';
 if(rule.problem)return rule.problem;
 const local=rule.type==='aggregate'&&nameNorm(rate.name)==='혼합골재울진도착도';
 if((!local&&nameNorm(rule.name)!==nameNorm(rate.name))||specNorm(rule.spec)!==specNorm(rate.spec))return '지정 적용 품목 또는 규격과 다름';
 if(rule.dbUnit&&unitNorm(rate.unit)!==rule.dbUnit)return '지정 단위 확인 필요';
 if(rule.category&&rule.category!==rate.category)return '지정 단가 종류와 다름';
 if(rule.unit&&volume(rule.unit)&&!volume(rate.unit))return '부피 단위 확인 필요';
 if(rule.type==='manualMix'&&(!(rate.labor>0&&rate.material>0)||!(rate.category==='일위대가'||/^U/.test(rate.code))))return '자재 포함 인력비빔 일위 확인 필요';
 if(['peJoint','joint32','angle'].includes(rule.type)&&!(rate.category==='일위대가'||/^U/.test(rate.code)))return '일위대가 확인 필요';
 return '';
}
