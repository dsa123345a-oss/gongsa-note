import {specNorm} from './match-similarity.js';
import {unitNorm} from './calc.js';

// Some legacy sheets label the already converted result as cubic metres.
// Do not convert again, or infer tonnes from volume without the density factor.
export function asphaltTonnes(row,q){
 const i=row.index,product='BB'+i+'*BE'+i+'*BH'+i;
 const expr=String(q.formula||'').toUpperCase().replace(/^\s*=/,'').replace(/[\s$]/g,'');
 if(expr!==product+'/1000'&&expr!=='('+product+')/1000')return false;
 const [area,depth,density]=['BB','BE','BH'].map(k=>row.cells[k]?.value);
 return density===2350&&[area,depth,q.value].every(v=>Number.isFinite(v)&&v>0)&&Math.abs(area*depth*density/1000-q.value)<1e-9;
}

// Each replacement is constrained to a DB category, name and specification.
// Keep original values in autoMatch.before so edits and undo can be checked.
const rule=(type,name,spec,category,reason,extra)=>({type,name,spec,category,reason,...extra});
const small=d=>[13,15,16].includes(d);
export function legacyRule(line,n,s){
 const group=String(line.group||'').replace(/\s/g,''),material=/자재|재료/.test(group);
 const dim=specNorm(s),d=Number(dim.match(/^d(\d+)$/)?.[1]);
 if(n==='혼합골재'){
  if(/^(?:d=?40(?:mm)?(?:\(기층용\)|기층용)|기층용)$/.test(s)&&unitNorm(line.unit)==='m3')
   return rule('aggregate','혼합골재, 영주, 도착도','D=40mm(기층용)','자재','40mm 기층용 · 울진 미수록 시 가까운 영주 도착도',{dbUnit:'m3'});
  if(!s)return {problem:'혼합골재 기층·보조기층 구분 필요'};
 }
 if(n==='회전점멸경고등'&&!s)return {problem:'회전점멸경고등 전압과 조 단위 확인 필요'};
 if(n==='위험표시판설치'&&!s)
  return rule('warningSign','위험표시판 설치','0.8*0.5','일위대가','위험표시판 설치 기본 0.8×0.5');
 if(n==='sts보호필름'&&!s&&unitNorm(line.unit)==='m')
  return rule('stsFilm','STS 보호필름','13SU-50SU','자재','STS 보호필름 공통 규격',{dbUnit:'m'});
 if(n==='kp주철직관'&&[80,100].includes(d)&&unitNorm(line.unit)==='m')
  return rule('kpPipe','KP 주철직관(2종)-에폭시분체','D'+d+'mm','자재','KP 직관 구경만 기재 · 2종 에폭시분체',{dbUnit:'m'});
 if(n==='sts소켓hidr'&&d)
  return rule('stsSocket','STS 소켓',(small(d)?13:d)+'SU(HI-DR 조인트)','자재','품명에 HI-DR 명시');
 if(n==='xl소켓'&&small(d))
  return rule('xlSocket','XL-속소켓','D15','자재','XL 소켓 · 10월 속소켓 D15');
 if(n==='pe이경소켓'&&/^d32xd(?:16|20|25)$/.test(dim))
  return rule('peReducer','PE 이경소켓','30×(16~25)','자재','PE 이경소켓에 한해 D32 지름과 지관 범위 적용');
 if(!material&&d===30){
  if(n==='밸브및콕류설치')return rule('valve32','밸브및콕류 설치','Φ32mm','일위대가','밸브 및 콕류 설치 D30 → D32');
  if(['sts이형관접합','sts이형관접합hidr'].includes(n))
   return rule('stsJoint32','STS 이형관 접합','Φ32mm/HI-DR조인트','일위대가','STS 이형관접합 D30 → D32');
 }
 if(!material&&d&&(n==='sts관부설'||n==='sts관접합및부설'&&d===30)){
  const size=small(d)?13:d===30?32:d;
  return rule('stsLaying','STS관 접합 및 부설','Φ'+size+'mm/HI-DR','일위대가','STS관 부설 · HI-DR'+(d===30?' D30 → D32':''));
 }
 if(n==='sts이형관접합hidr'&&d&&!material)
  return rule('stsJoint','STS 이형관 접합','Φ'+(small(d)?13:d)+'mm/HI-DR조인트','일위대가','품명에 HI-DR 명시');
 if(n==='계량기보호통설치'&&!material){
  const h=dim.match(/^d(\d+)xh800(?:mm)?$/);
  if(h)return rule('meterWork','계량기보호통 설치','Φ'+(small(+h[1])?13:h[1])+'mm','일위대가','계량기 보호통 H800 · 설치 일위는 구경 기준');
 }
 if(/^새들붙이분수전(?:주철관용|pe용)$/.test(n)){
  const ports=dim.match(/^d(\d+)xd(\d+)$/);
  if(ports&&small(+ports[2]))return rule('saddle',line.name,'D'+ports[1]+'×15','자재','본관·관종 유지 · 지관 13·15·16 호환');
 }
 if((n==='pvc파이프'&&!s)||((n==='pvc파이프'||n==='pvc관'&&unitNorm(line.unit)==='m')&&[15,16,20,25,40,100,125,150].includes(d)))
  return rule('waterPVC','PVC 파이프 (수도용)','D'+(d===15?16:d||150)+'mm','자재',(!s?'구경 미기재 · D150 적용':'D'+d)+' · 수도용 PVC');
 if(n==='아스콘'&&/^(?:표층|기층)용?$/.test(s)){
  const unit=unitNorm(line.unit);
  if(!['ton','t'].includes(unit)&&!(unit==='m3'&&line.asphaltTonnes&&line.qty===line.sourceQty))
   return {problem:'아스콘 수량이 톤으로 환산됐는지 확인 필요'};
  return rule('asphalt',line.name,s.slice(0,2)+'용','자재',unit==='m3'?'면적 × 두께 × 2350 ÷ 1000 확인 · 톤 수량 유지':'아스콘 층 구분',{dbUnit:'ton'});
 }
 if(n==='레미콘'&&/^(?:t=?(?:15|20)cm)?$/.test(s)){
  if(unitNorm(line.unit).replace(/당$/,'')!=='m3')return {problem:'레미콘 부피 수량 확인 필요'};
  return rule('readyMix','레미콘','25-21-08','자재','규격 미기재 또는 포장 두께만 표기 · 25-21-08',{unit:'㎥'});
 }
 if(n==='레미콘타설'){
  if(!/^(?:인력운반(?:타설)?|인력운반타설[/(]무근구조물\)?)$/.test(s))return {problem:'레미콘 타설 방식 확인 필요'};
  if(unitNorm(line.unit).replace(/당$/,'')!=='m3')return {problem:'타설 수량 단위 확인 필요'};
  return rule('pour','레미콘타설(인력운반타설)','무근구조물','단가산출','인력운반타설 명시',{unit:'㎥'});
 }
 if(n==='와이어메쉬'&&/^(?:#6,?150[x×*]150)?$/.test(s)){
  if(material)return rule('mesh','와이어메쉬(용접철망)','#6, 150×150','자재','자재대 · 용접철망');
  if(/포장공/.test(group))return rule('meshWork','와이어메쉬 바닥깔기','','단가산출','포장공 · 바닥깔기');
  return {problem:'와이어메쉬 자재·시공 구분 필요'};
 }
 if(/^pe엘보(?:(?:45|90)(?:도|°))?$/.test(n)){
  const m=s.match(/^(?:d=?|φ|ø)?(\d+?)(?:mm|a|su)?(?:[/(,]?(45|90)(?:도|°)\)?)?$/);
  const byName=n.match(/45|90/)?.[0];
  if(!m||byName&&m[2]&&byName!==m[2])return {problem:'PE 엘보 구경·각도 확인 필요'};
  const angle=byName||m[2]||'90',size=small(+m[1])?16:+m[1]===30?32:+m[1];
  return rule('peElbow','PE 엘보','D'+size+'mm/'+angle+'도','자재','PE 엘보 '+(byName||m[2]?'명시':'기본')+' 각도 '+angle+'도');
 }
 if(['제수변철개','제수변철개설치','제수변철개철거및설치'].includes(n)){
  const mid=/^(?:중형철개|일체형\(중형철개\)|d318(?:xd200)?)$/.test(dim);
  const two=/^(?:[2이]단철개|d265(?:xd200|철개|\([2이]단철개\))?)$/.test(dim)||/^[dφ]?265\([2이]단철개\)$/.test(s);
  if(!mid&&!two)return {problem:'철개 종류·규격 확인 필요'};
  const reason=mid?'중형철개 D318×200':'2단철개 D265×200';
  if(n==='제수변철개')return rule('coverMaterial',mid?'제수변중형철개':'제수변철개',mid?'D318×200':'D265×200','자재',reason);
  return rule('cover',line.name,mid?'일체형(중형철개)':'Φ265(2단철개)','단가산출',reason,{diameterFree:mid});
 }
 if(n==='제수밸브보호통일체형'&&/^(?:d?265철개|d265|d265\([2이]단철개\))$/.test(s))
  return rule('coverHousing',line.name,'265철개(50~200mm)','자재','일체형 보호통 265철개');
 if(n==='제수밸브보호통설치'&&s==='frp보호통')
  return rule('frpWork',line.name,'FRP 보호통','단가산출','FRP 보호통 설치 공통품',{diameterFree:true});
 if(n==='관보온'){
  const size=s.replace(/([/x×*,])(25|50)t$/,'$1t$2').match(/^(?:d=?|φ)?(\d+)(?:mm)?[/x×*,]t=?(25|50)(?:mm)?$/);
  if(size)return rule('insulation','관 보 온(일반마감)','(Φ'+(small(+size[1])?15:size[1])+'×T'+size[2]+')','일위대가','관보온 구경·두께 일치 · 일반마감');
 }
 if(n==='관로경고테이프설치'&&!s&&!material)return rule('tape','관로경고테이프부설','','일위대가','관로경고테이프 설치 · 부설');
 return null;
}
