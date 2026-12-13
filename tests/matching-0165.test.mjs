import test from 'node:test';
import assert from 'node:assert/strict';
import {defaultCharges} from '../dist/calc.js';
import {applyAutoLinks,planAutoLinks,incompatibleAutoLinks} from '../dist/auto-link.js';
import {extractQuantities} from '../dist/workbook.js';
import {designRule} from '../dist/design-matching.js';
import {asphaltTonnes} from '../dist/legacy-matching.js';

const line=(name,spec='',unit='개',group='자재대')=>({name,spec,unit,group,id:'x',qty:2,sourceQty:2,status:'unmatched',sourceFile:'수량.xlsx'});
const item=(name,spec,unit='개',category='자재')=>({name,spec,unit,category,code:'M'+spec,total:100,material:100,expense:0,labor:0,other:0});
function link(l,...items){
 const project={lines:[l],charges:defaultCharges(),mappings:{}};
 const plans=planAutoLinks(project,[{id:'db',name:'DB',items}]);
 const linked=applyAutoLinks(project,plans.filter(r=>r.recommended),'test');
 assert.equal(incompatibleAutoLinks(linked).length,0);
 return linked.lines[0];
}
test('PVC 수도용과 일반관 분리, 빈 규격만 D150 기본값',()=>{
 const rates=[item('PVC파이프(일반관)','D=150mm(VG2)','M'),item('PVC 파이프 (수도용)','D150mm','M'),item('PVC 파이프 (수도용)','D100mm','M')];
 for(const [spec,expected] of [['','D150mm'],['D100','D100mm'],['D=150mm','D150mm']]){
  const l=link(line('PVC파이프',spec),...rates);
  assert.equal(l.spec,expected);assert.equal(l.qty,2);assert.equal(l.unit,'M');assert.equal(l.autoMatch.before.spec,spec);
 }
 assert.equal(link(line('PVC파이프','D100'),rates[0],rates[1]).status,'unmatched');
 assert.equal(link({...line('PVC파이프'),specError:'오류'},...rates).status,'unmatched');
 assert.equal(designRule(line('PVC파이프','D80~150')),null);
});
test('PE 엘보 각도와 구경을 함께 확인하고 없는 45도를 90도로 바꾸지 않음',()=>{
 const r=[item('PE 엘보','D50mm/45도'),item('PE 엘보','D50mm/90도'),item('PE 엘보','D40mm/90도')];
 assert.equal(link(line('PE엘보','D50'),...r).spec,r[1].spec);
 assert.equal(link(line('PE엘보','D50/45도'),...r).spec,r[0].spec);
 assert.equal(link(line('PE엘보','D40/45도'),...r).status,'unmatched');
 assert.equal(link(line('PE엘보(90도)','D50/45도'),...r).status,'unmatched');
 assert.equal(link(line('PE엘보',''),...r).status,'unmatched');
});
test('레미콘 자재와 타설 방식 분리, 면적 또는 빈 타설 방식은 보류',()=>{
 const r=item('레미콘','25-21-08','㎥');
 for(const s of ['','t=15cm','T=20cm'])assert.equal(link(line('레미콘',s,'㎥'),r).spec,r.spec);
 assert.equal(link(line('레미콘','','㎡'),r).status,'unmatched');
 const work=item('레미콘타설(인력운반타설)','무근구조물','㎥','단가산출');
 for(const s of ['','무근','인력비빔'])assert.equal(link(line('레미콘타설',s,'㎥','포장공'),work).status,'unmatched');
 assert.equal(link(line('레미콘타설','인력운반타설','㎥','포장공'),work).rate.name,work.name);
});
test('와이어메쉬 공종과 DB 종류 일치, 일치하지 않으면 보류',()=>{
 const mat=item('와이어메쉬(용접철망)','#6, 150×150','㎡'),work=item('와이어메쉬 바닥깔기','','㎡','단가산출');
 const l=line('와이어메쉬','','㎡','2. 포장공');
 assert.equal(link(l,mat,work).name,work.name);
 assert.equal(link({...l,group:'사급자재대'},work,mat).name,mat.name);
 assert.equal(link(l,mat).status,'unmatched');
 assert.equal(link(l,{...work,category:'자재'}).status,'unmatched');
});
test('철개 자재·설치·철거 후 설치를 구분하고 중형을 2단으로 대체하지 않음',()=>{
 const r=[item('제수변철개','D265×200'),item('제수변중형철개','D318×200')];
 assert.equal(link(line('제수변철개','2단철개'),...r).spec,r[0].spec);
 assert.equal(link(line('제수변철개','중형철개'),...r).spec,r[1].spec);
 const v=item('제수변 철개 설치','일체형(중형철개)','개소','단가산출');
 assert.equal(link(line('제수변철개 설치','중형철개','개소','배관공'),v).rate.spec,v.spec);
 assert.equal(link(line('제수변철개 철거 및 설치','중형철개','개소','배관공'),v,{...v,name:'제수변 철개 철거 및 설치',spec:'Φ265(2단철개)'}).status,'unmatched');
});
test('구형 근거 칸의 관보온과 인력운반 표기만 추출',()=>{
 const row=(index,o)=>({index,cells:Object.fromEntries(Object.entries(o).map(([k,value])=>[k,{value,ref:k+index}]))});
 const data=extractQuantities({name:'수량',rows:[row(1,{B:'품명',C:'규격',F:'산출근거',S:'수량',U:'단위'}),
 ...['D20mm,T25','D16XT50','2×3','인력운반타설'].map((F,i)=>row(i+2,{B:i===3?'레미콘타설':'관보온',F,S:1,U:i===3?'㎥':'M'}))]});
 assert.deepEqual(data.rows.map(l=>l.spec),['D20mm,T25','D16XT50','','인력운반타설']);
 assert.equal(designRule(data.rows[1]).spec,'(Φ15×T50)');
});
test('아스콘은 검증된 톤 수식만 수량 유지, 실제 부피 및 변경 수량 보류',()=>{
 const row={index:9,cells:{BB:{value:4},BE:{value:0.05},BH:{value:2350}}};
 const q={value:0.47,formula:'(BB9*BE9*BH9)/1000'};
 assert.ok(asphaltTonnes(row,q));assert.ok(!asphaltTonnes(row,{...q,value:1}));
 assert.ok(!asphaltTonnes(row,{...q,formula:'BB9*BE9*BH9'}));
 const r=item('아스콘','표층용','톤'),l={...line('아스콘','표층','㎥'),asphaltTonnes:true,qty:q.value,sourceQty:q.value};
 assert.equal(link(l,r).qty,0.47);assert.equal(link(l,r).unit,'톤');
 assert.equal(link({...l,qty:1},r).status,'unmatched');
 assert.equal(link({...l,asphaltTonnes:false},r).status,'unmatched');
});
test('KP 접합부속은 자재로 구분하고 이탈방지 명시는 일반형으로 대체하지 않음',()=>{
 const r=item('KP 접합부속','D80mm','조');
 assert.equal(link(line('KP 접합부속','D80','조'),r).status,'confirmed');
 assert.equal(link(line('KP 접합부속','D80/이탈방지','조'),r).status,'unmatched');
});

test('혼합골재 40mm 기층용은 울진 우선, 없으면 영주 도착도, 보조기층·미기재 보류',()=>{
 const r=['안동','영주','울진'].map(t=>item('혼합골재, '+t+', 도착도','D=40mm(기층용)','㎥'));
 const l=line('혼합골재','D=40mm(기층용)','㎥');
 assert.equal(link(l,...r).name,r[2].name);
 assert.equal(link(l,r[0],r[1]).name,r[1].name);
 assert.equal(link(l,r[0]).status,'unmatched');
 assert.equal(link({...l,spec:'D=75mm(보조기층용)'},...r).status,'unmatched');
 assert.equal(link({...l,spec:''},...r).status,'unmatched');
});
test('기본 규격은 지정된 품명에만 적용하고 명시된 다른 규격은 덮어쓰지 않음',()=>{
 for(const [l,r] of [
  [line('회전점멸경고등','DC3V','조'),item('회전점멸경고등','DC3V','조')],
  [line('위험표지판 설치','','식','부대공'),item('위험표시판 설치','0.8*0.5','개소','일위대가')],
  [line('STS 보호필름','','m'),item('STS 보호필름','13SU-50SU','M')],
  [line('KP 주철직관','D80','M'),item('KP 주철직관(2종)-에폭시분체','D80mm','M')],
  [line('STS 소켓(HI-DR)','D20'),item('STS 소켓','20SU(HI-DR 조인트)')],
  [line('새들붙이분수전(주철관용)','D100×16'),item('새들붙이분수전(주철관용)','D100×15','조')]
 ]){
  const chosen=link(l,r);assert.equal(chosen.rate?.spec,r.spec,l.name);
  assert.equal(chosen.qty,l.qty);
  assert.equal(link({...l,spec:'D500'},r).status,'unmatched');
 }
 assert.equal(designRule(line('회전식경광등')),null);
 assert.equal(designRule(line('KP 주철직관','D80','본')),null);
});

test('단일 D30 일위 예외는 지정된 작업에만 적용, 복합과 자재는 제외',()=>{
 for(const [n,s] of [['밸브및콕류설치','Φ32mm'],['STS 이형관접합','Φ32mm/HI-DR조인트'],['STS 접합 및 부설','Φ32mm/HI-DR']]){
  const l=line(n,'D30','개소','배관공');
  assert.equal(designRule(l).spec,s);
  assert.equal(designRule({...l,spec:'D30×20'}),null);
  assert.equal(designRule({...l,group:'자재대'}),null);
 }
 assert.equal(designRule(line('STS관 부설','D15','M','배관공')).spec,'Φ13mm/HI-DR');
 assert.equal(designRule(line('STS관 부설','나사식 D20','M','배관공')),null);
 assert.equal(designRule(line('PE직관','D30','M')).spec,'D32mm');
});
test('XL 속소켓과 PE 이경소켓 연결은 유니온과 이경티 또는 반대 방향으로 확장하지 않음',()=>{
 const suc=item('XL-속소켓','D15');
 assert.equal(link(line('XL소켓','D16'),item('XL-유니온','D15'),suc).name,suc.name);
 const r=item('PE 이경소켓','30×(16~25)');
 for(const spec of ['D32×16','D32X20','32*25mm'])assert.equal(link(line('PE이경소켓',spec),r).status,'confirmed');
 for(const spec of ['D32×32','D32×15','25×32'])assert.equal(designRule(line('PE이경소켓',spec)),null);
 assert.equal(designRule(line('PE이경티','D32×16')),null);
});
