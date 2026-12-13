// Strict rules for the old waterworks quantity sheets. A rule only describes
// the expected DB item. The normal category/price/cost-basis checks still run.
import {unitNorm} from './calc.js';
import {nameNorm,specNorm} from './match-similarity.js';
const mat=(name,spec,reason)=>({type:'waterMaterial',name,spec,category:'자재',reason});
const work=(name,spec,reason,category='일위대가')=>({type:'waterWork',name,spec,category,reason});
const cost=(...args)=>work(...args,'단가산출');
const small=d=>[13,15,16].includes(d);
const bore=d=>small(d)?15:d;
const ports=s=>s.match(/^d(\d+)xd(\d+)$/)?.slice(1).map(Number);
const route=/^(북면|죽변면?|울진읍?|근남면?|매화면?|기성면?|평해읍?|온정면?|후포면?|금강송면?)(?:[-↔⇔]울진읍?)?$/;

// In this form S is perimeter minus an open side. A volume label alone
// never justifies assigning a price per metre.
export function cutLength(row,q){
 const i=row.index;
 const formula=String(q?.formula||'').toUpperCase().replace(/[\s$]/g,'').replace(/^=/,'');
 if(q.ref!=='S'+i||formula!=='(I'+i+'+K'+i+')*M'+i+'-O'+i)return false;
 const [width,length,count,skip]=['I','K','M','O'].map(k=>row.cells[k]?.value);
 return count===2&&[width,length,skip,q.value].every(v=>Number.isFinite(v)&&v>0)&&
  (skip===width||skip===length)&&Math.abs((width+length)*count-skip-q.value)<1e-8;
}

function waterMaterial(line,n,s,d,dim){
 if(/^레미콘t=?(?:15|20)cm$/.test(n)&&/^25-21-0[89]$/.test(s)){
  if(!(line.qty>0)||line.quantityError||unitNorm(line.unit)!=='m3')return {problem:'레미콘 부피 수량 확인 필요'};
  return {...mat('레미콘','25-21-08','품명에 포장 두께 병기 · 레미콘 25-21-08 적용'),unit:'㎥'};
 }
 const pair=ports(dim);
 if(['xl직관','xl관'].includes(n)&&small(d)&&unitNorm(line.unit)==='m')
  return {...mat('XL-파이프','D15','XL 직관 · 13·15·16 호환'),dbUnit:'m'};
 if(['개','ea'].includes(unitNorm(line.unit))){
  if(n==='pe마감캡'&&d)return mat('PE 엔드캡','D'+d+'mm','PE 마감캡 · 같은 구경 엔드캡');
  if(n==='pe이경t'&&pair&&pair[0]===50&&[16,20,25].includes(pair[1]))
   return mat('PE 이경티','50×(16~25)','PE 이경T · 본관과 분기 규격 범위 확인');
  const bend=n.match(/^(11|22|45|90)(?:도|°)kp소켓곡관b$/);
  if(bend&&d)return mat(bend[1]+'˚KP소켓곡관(B)','D'+d+'mm (표준형)','KP 소켓곡관 B형 · 각도와 관경 일치');
  const peBend=n==='pe곡관'&&s.match(/^d(\d+)(?:mm)?\/(45|90)(?:도|°)$/);
  if(peBend)return mat('PE 곡관('+peBend[2]+'˚)','D'+peBend[1]+'mm','PE 곡관 · 각도와 관경 일치');
 }
 if(n==='xl엘보'&&d)return mat('XL-양엘보','D'+bore(d),'XL 엘보 형식 미기재 · 양엘보');
 if(n==='pe직관'&&d===80)return mat('PE 직관','D75mm','PE 직관 D80 → D75');
 if(n==='sts직관'&&d===32)return mat('STS 직관','D30SU','STS 직관 D32 → 30SU');
 if(['sts이경티','sts이경소켓'].includes(n)&&pair?.includes(32)&&pair[0]>pair[1]){
  const [a,b]=pair.map(v=>v===32?30:v);
  if(a>b)return mat(line.name,a+'×'+b,'STS 이경 자재 · 32측만 30SU 적용');
 }
 if(n==='pe정티'&&pair&&pair[0]===pair[1])return mat('PE 정티','D'+pair[0]+'mm','양쪽 동일 구경 정티');
 if(n==='pe엔드캡'&&small(d))return mat('PE 엔드캡','D16mm','PE 엔드캡 13·15·16 호환');
 if(n==='fpr제수밸브보호통'&&/^(?:80~150|200~250)$/.test(s))return mat('FRP 제수밸브보호통',s,'FRP 철자 보정 · 규격 유지');
 if(n==='kp이탈방지압륜'&&d)return mat('이탈방지압륜(KP부속)','D'+d+'mm','KP 압륜 자재');
 if(n==='소프트제수밸브나사식'&&d===30)return mat('소프트실제수밸브(나사식)','D=32mm,표준형','나사식 유지 · D30 → D32');
 if(n==='소프트실제수빌브'&&d>0&&d<50)return mat('소프트실제수밸브(나사식)','D='+(d===30?32:bore(d))+'mm,표준형','제수빌브 철자 보정 · D50 미만 나사식');
 if(n==='새들붙이분수전'){
  if(!pair)return {problem:'새들 본관·지관 확인 필요'};
  const [main,branch]=pair;
  const type=[50,75].includes(main)?'PE용':[80,150,250,300].includes(main)?'주철관용':null;
  if(!type)return {problem:'새들 본관 재질 확인 필요'};
  return mat('새들붙이분수전('+type+')','D'+main+'×'+bore(branch),'본관 D'+main+' · '+type+' · 지관 구경 확인');
 }
 if(n==='sts밸브소켓hidr'&&pair&&pair[0]===20&&[15,20].includes(pair[1]))
  return mat('STS 밸브소켓','20SU×'+pair[1]+'A','HI-DR 표기 · 관측과 나사측 구경 분리');
 if(n==='sts새들연결소켓'&&d===32)return mat('STS 새들연결소켓','30SU','STS 새들연결소켓 D32 → 30SU');
 if(['sts소켓','sts소켓hidr'].includes(n)&&(d===32||small(d)))
  return mat('STS 소켓',(small(d)?13:30)+'SU(HI-DR 조인트)','STS 소켓 · HI-DR 호환 구경');
 if(['pe직관','pe청동밸브소켓'].includes(n)&&d===30)return mat(line.name,'D32mm','지정 PE 자재 D30 → D32');
 if(n==='pe직관'&&small(d))return mat('PE 직관','D16mm','PE 직관 13·15·16 호환');
 if(n==='소프트제수밸브'&&d&&d<50)
  return mat('소프트실제수밸브(나사식)','D='+(d===30?32:bore(d))+'mm,표준형','D50 미만 형식 미기재 · 나사식 표준형');
 if(['소형감압변','소형감압밸브'].includes(n)&&[15,20].includes(bore(d)))
  return mat('급수용감압밸브','D'+bore(d)+'mm','급수용 감압밸브 자재');
 if(n==='계량기보호통'&&d)return mat('계량기보호통','D'+bore(d)+'×H800mm','계량기 보호통 높이 미기재 · H800');
 if(n==='제수밸브보호통일체형'&&s==='256철개(50~200mm)')return mat(line.name,'265철개(50~200mm)','일체형 보호통 256 → 265 오타 보정');
 if(n==='와이어메쉬용접철망'&&dim==='d150xd150')return mat(line.name,'#6, 150×150','용접철망 자재 · 150×150');
 if(n==='강모래'&&!s&&unitNorm(line.unit)==='m3')return mat('모래','강모래','강모래 자재');
 if(n==='가교발포폴리에틸렌보온재'){
  const size=s.match(/^d(\d+)(?:mm)?[/x×*]t(25|50)(?:mm)?$/);
  if(size)return mat('가교발포폴리에틸렌보온제','D'+bore(+size[1])+'mm/T'+size[2]+'mm','보온재 구경 및 두께 일치');
 }
 if(n==='kp소켓곡관'){
  const size=s.match(/^d(80|100)(?:mm)?\/(45|90)(?:도|°)$/);
  if(size)return mat(size[2]+'˚KP소켓곡관(B)','D'+size[1]+'mm (표준형)','KP 소켓곡관 명시 각도 및 구경 · B형');
 }
 return null;
}

function waterWork(line,n,s,d,dim){
 const unit=unitNorm(line.unit);
 if(['무근콘리트','무금콘크리트'].includes(n)&&s==='인력비빔'&&unit==='m3'&&/포장/.test(line.group||''))
  return {...work('무근콘크리트','인력비빔','무근콘크리트 오타 · 인력비빔 명시'),type:'manualMix',unit:'㎥'};
 if(n==='관보온'&&d)return {problem:'관보온 두께 확인 필요'};
 if(n==='관로경고테이프'&&!s&&unit==='m'&&/부대공/.test(nameNorm(line.group)))return work('관로경고테이프부설','','부대공 경고테이프 부설');
 if(n==='소형감압변설치'&&small(d))return work('소형감압변 설치','Φ15mm','소형감압변 설치 13·15·16 호환');
 if(n==='sts관접합및부설hidr'&&d&&unit==='m')return work('STS관 접합 및 부설','Φ'+(small(d)?13:d===30?32:d)+'mm/HI-DR','STS 접합 및 부설 · HI-DR 명시');
 if(n==='pe관접합및부설'&&d===80&&unit==='m')return work('PE관 접합및부설','Φ75mm','PE관 접합 및 부설 D80 → D75');
 if(n==='pe이형관접합'&&d===80)return work('PE 이형관 접합','Φ75mm','PE 이형관접합 D80 → D75');
 if(n==='pe관이형관접합'&&d)return work('PE 이형관 접합','Φ'+(d===32?30:small(d)?16:d)+'mm','PE관 이형관접합 · PE 이형관 접합');
 if(n==='차선도색융착식일반형운행도로'&&s==='백색실선')return {problem:'차선도색 통제·시공 방식 확인 필요'};
 if(n==='소프트제수밸브설치'&&d===30)return work('소프트지수밸브 설치','Φ32mm','소프트지수밸브 설치 D30 → D32');
 if(['부단수새들분수전분기','부단수새들분기'].includes(n)){
  const pair=ports(dim);
  if(pair&&(pair[0]===75||n==='부단수새들분기')){
   const [main,b]=pair,range=b>=13&&b<=20?'13~20':b>=25&&b<=32?'25~32':b>=40&&b<=50?'40~50':'';
   if(range)return work('부단수 새들분수전 분기','Φ'+(main===75?80:main)+'*('+range+')',main===75?'분기 일위만 본관 D75 → D80 · 자재 유지':'본관과 지관 범위 일치');
  }
 }
 if(n==='노면청소'&&unit==='a'&&(!s||s==='소규모공사'))
  return work('아스콘덧씌우기노면청소','소규모공사','노면청소 소규모공사 · a 단위');
 if(n==='옥외소화전설치'&&!s)return work('옥외 소화전 설치','지상식 쌍구형','형식 미기재 · 지상식 쌍구형 설치');
 if(n==='임시통행철판설치'&&!s&&unit==='식')return work('임시통행철판 설치','1.2×2.4','구형 임시통행철판 설치 1.2×2.4');
 if(n==='위험표시판'&&!s&&unit==='개소')return work('위험표시판 설치','0.8*0.5','부대공 위험표시판 설치');
 if(n==='관로경고테이플설치'&&!s&&unit==='m')return work('관로경고테이프부설','','경고테이프 설치 표기 보정');
 if(n==='보도블록철거및설치')return {problem:'보도블록 철거·설치 중복 또는 수량 확인 필요'};
 if(unit==='m2'&&!s){
  if(n==='보도블록철거')return cost('보도용 블록 인력철거','B-Type','보도블록 철거 · 인력');
  if(n==='보도블록설치')return cost('보도용 블록 설치(소형)','B-Type, t=8cm이하','보도블록 설치 · 소형');
 }
 if(n==='소파보수'&&['','포장복구','아스콘'].includes(s))return {problem:'소파보수 A·B형 미기재'};
 if(unit==='m3'){
  if(['터파기','되메우기','되메우기및다짐'].includes(n)){
   const m=s.match(/^(?:장비|기계|백호)(\d+)%\+인력(\d+)%$/);
   if(m&&+m[1]+ +m[2]!==100)return {problem:'장비·인력 비율 합계 확인 필요'};
   if(m&&[80,90].includes(+m[1]))return cost(n==='터파기'?n:'되메우기및다짐','백호(0.2㎥)'+m[1]+'%+인력'+m[2]+'%','장비 용량 미기재 · 백호 0.2㎥ · 비율 유지');
  }
  if(/^(?:콘크리트|아스팔트|아스콘)(?:포장)?깨기$/.test(n)){
   if(s==='장비100%')return cost((n.startsWith('콘크리트')?'콘크리트':'아스팔트')+'포장깨기','대형브레이커+0.2㎥','장비 100% 포장깨기');
   if(s==='인력100%'&&n.startsWith('콘크리트'))return cost('무근콘크리트깨기','인력','인력 100% 무근콘크리트깨기');
  }
  if(n==='콘크리트'&&s==='무근/인력'&&/포장/.test(line.group||''))return {...work('무근콘크리트','인력비빔','무근/인력 명시 · 자재 포함'),type:'manualMix',unit:'㎥'};
 }
 if(/^(?:콘크리트|아스팔트)절단$/.test(n)&&s==='장비100%'){
  const perimeter=line.cutLength&&line.sourceQty===line.qty&&line.qty>0&&unit==='m3';
  if(unit!=='m'&&!perimeter)return {problem:'포장절단 길이 수량 확인 필요'};
  return {...cost(n.replace('절단',' 포장절단'),'',perimeter?'절단 둘레 산식 검증 · 길이 수량 유지':'포장절단 · 길이 수량'),unit:'M',dbUnit:'m'};
 }
 return null;
}

export function quantityRule(line){
 const n=nameNorm(line.name),s=String(line.spec||'').normalize('NFKC').toLowerCase().replace(/\s/g,'');
 if(/^현장점검(?:비)?$/.test(n)&&line.bucket==='waste'&&/현장점검/.test(line.group)&&unitNorm(line.unit)==='식'&&!s)
  return work('현장점검비','','현장점검비 별도 계상 · 제경비 제외 및 부가세만 적용');
 if(line.bucket==='waste'||/폐기물처리/.test(nameNorm(line.group))){
  const local=route.exec(s);
  if(local&&/^(?:폐)?(?:콘크리트|아스콘)$/.test(n)&&unitNorm(line.unit)==='ton')
   return work('폐기물처리',n.replace(/^폐/,'')+'('+local[1]+'⇔울진)','폐기물처리 공종 · 재질 및 출발지 명시');
  return null;
 }
 const dim=specNorm(s),d=Number(dim.match(/^d(\d+)$/)?.[1]);
 const inMaterials=/자재|재료/.test(line.group||'')||line.bucket==='government';
 return inMaterials?waterMaterial(line,n,s,d,dim):waterWork(line,n,s,d,dim);
}
