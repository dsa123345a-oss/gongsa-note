import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {inflateRawSync} from 'node:zlib';
import {importEst} from '../dist/est.js';
import {attachMachineBasis} from '../dist/est-edit.js';
import {planAutoLinks,applyAutoLinks,incompatibleAutoLinks,lineSignature} from '../dist/auto-link.js';
import {compatibleWork,automaticRateMismatch} from '../dist/match-similarity.js';
import {collapseEstimateCopies} from '../dist/library-search.js';
const line=(name,spec='',unit='개',group='자재대')=>({id:name+'|'+spec,name,spec,unit,group,qty:2,status:'unmatched',bidPercent:95});
const rate=(name,spec,code='M01',total=100)=>({name,spec,unit:'개',code,total,material:total,labor:0,expense:0,other:0,category:'자재',source:'추가'});
const plan=(l,items,extra={})=>planAutoLinks({lines:[l],...extra},[{name:'추가',id:'a',items}],'','a',{rules:[]})[0];

test('같은 철자 일부나 저장한 과거 연결이 부속과 작업 종류를 바꾸지 않는다',()=>{
 for(const [a,b] of [['제수밸브보호통 설치','계량기보호통 설치'],['합플랜지','PM 플랜지티'],['레미콘 타설','레미콘'],['STS 플랜지','플랜지관'],['PE소켓','PE이경소켓'],['HI-VP 연결소켓','PVC 연결소켓'],['KP 플랜지소켓관','PM 플랜지소켓관'],['STS 이형관 접합','HI-3R 이형관 접합'],['STS엘보','STS엘보(이중링프레스식)'],['소프트실제수밸브(나사식)','소프트실제수밸브'],['부단수할정자관 부설및접합','부단수 천공 분기점 분기'],['보조기층부설','보조기층운반'],['원인자부담금','수수료']]){
  const l=line(a,'D50'),r=rate(b,'D50'),p={lines:[l],mappings:{[lineSignature(l)]:r}};
  assert.equal(compatibleWork(l,r),false,a);
  assert.equal(plan(l,[r],p).recommended,false,a);
  assert.equal(applyAutoLinks(p,[{line:l,rate:r}],'stale').lines[0].status,'unmatched',a);
  assert.equal(incompatibleAutoLinks({lines:[{...l,rate:r,autoMatch:{before:l}}]}).length,1,a);
 }
});
test('동일 코드의 내역 사본 중복은 숨겨도 파일에서 지정한 원래 단위로 찾는다',()=>{
 const original={...rate('PE소켓','D20'),unit:'개당',table:'StuffcDat'},copy={...original,table:'EstMainDat',unit:'개',category:'내역단가'};
 assert.deepEqual(collapseEstimateCopies([copy,original]),[original]);
 const l=line('PE소켓','D20'),row=plan({...l,dbReference:{state:'linked',expected:l,target:copy}},[copy,original]);
 assert.equal(row.recommended,true);assert.equal(row.rate.unit,'개');
 const conflict=plan(l,[rate(l.name,'20A'),rate(l.name,'S20SU','M02',120)]);
 assert.equal(conflict.recommended,false);assert.equal(conflict.blocked,true);assert.match(conflict.reason,/여러 개/);
});
test('방향이 다른 복합관경, 규격 수식 오류와 길이·본수 환산은 검토 전 금액에서 제외',()=>{
 const socket=rate('STS밸브소켓','20SU×15A');
 assert.equal(plan(line(socket.name,'Φ20mm*D15'),[socket]).recommended,true);
 for(const spec of ['D15×20','D15/20','D20×25'])assert.equal(plan(line(socket.name,spec),[socket]).recommended,false,spec);
 assert.equal(plan({...line(socket.name,'D20×15'),specError:'미계산'},[socket]).recommended,false);
 assert.ok(automaticRateMismatch(line('KP직관','D80','M'),{...rate('KP직관','D80'),unit:'본'}));
 const saddle=rate('부단수새들분수전분기','Φ80*(15~20)');
 assert.equal(plan(line(saddle.name,'80×20'),[saddle]).recommended,true);
 for(const spec of ['80×25','20×80','D20'])assert.equal(plan(line(saddle.name,spec),[saddle]).recommended,false,spec);
});
test('KP 압륜 가산품을 표준품과 섞지 않고, 미기재 상차는 기본값을 추측하지 않는다',()=>{
 const name='KP 메커니컬 접합 및 부설',a=line(name,'D80','본','배관공'),b=line(name,'D80 (이탈방지압륜사용)','본','배관공');
 const items=[a,b].map((l,i)=>({...rate(name+'(인력)',l.spec,'U'+i),unit:'본',category:'일위대가'}));
 for(const [i,l] of [a,b].entries()){
  const r=plan(l,items);assert.equal(r.recommended,true);assert.equal(r.rate.code,'U'+i);
  assert.equal(plan(l,[items[1-i]]).recommended,false);
 }
 const load=line('폐기물상차','','㎥','토공');
 assert.equal(plan(load,[{...rate(load.name,'인력'),unit:'㎥'}]).recommended,false);
});
test('실제 추가·월별 DB를 적용하고 중기운반의 경비 처리와 운반 거리, 소운반 방식을 구분',async()=>{
 const release=JSON.parse(await readFile(new URL('../release.json',import.meta.url),'utf8')),libs=[];
 for(const {name,role} of release.defaultDatabases){
  const lib=attachMachineBasis(await importEst(await readFile(new URL('../seed/'+name,import.meta.url)),name,inflateRawSync));
  lib.bundledDefault=role;lib.priceUpdateReference=role==='resource';libs.push(lib);
 }
 const added=libs.find(l=>l.bundledDefault==='assembly');
 const haul=s=>line('중기운반',s,'식','부대공'),subjects=['아스콘','레미콘','모래','보조기층'];
 const rows=[haul('덤프트럭 4.5ton'),haul('덤프트럭 4.5톤 (L=25km)'),haul('덤프트럭4.5톤 L=35km'),haul('덤프트럭4.5톤 L=30km'),
  ...subjects.map(n=>line(n+' 소운반','','㎥','부대공')),line('레미콘소운반','인력','㎥','부대공'),line('모래소운반','덤프1.0톤','㎥','부대공'),
  line('폐콘크리트','후포면','톤','폐기물처리비'),line('폐아스콘','북면','톤','폐기물처리비'),line('부단수새들분수전분기','D80×20','개소','배관공'),
  line('되메우기 0.2㎥','기계80%+인력20%','㎥','토공'),line('STS엘보','D20'),line('PE소켓','S20SU'),line('나사식접합','D16','개소','배관공'),line('STS이형관접합','D15','개소','배관공'),line('STS보호필름','D20','M')];
 for(const workType of ['new','emergency','any']){
  const p={lines:rows,workType},plans=planAutoLinks(p,libs,'',added.id),linked=applyAutoLinks(p,plans.filter(r=>r.recommended),'test').lines;
  if(workType==='any')assert.equal(plans[0].recommended,false);
  else assert.equal(linked[0].rate.total,workType==='new'?277180:394071);
  for(const [index,distance,amount] of [[1,25,277180],[2,35,394071]]){
   assert.equal(linked[index].rate.haulDistanceKm,distance);assert.equal(linked[index].rate.total,amount);
   assert.equal(linked[index].rate.expense,amount);assert.equal(linked[index].rate.labor,0);
   assert.equal(linked[index].status,'confirmed');assert.equal(linked[index].bidPercent,95);
  }
  assert.equal(plans[3].recommended,false);
  for(const [i,n] of subjects.entries()){
   const row=linked[i+4];assert.equal(row.name.replace(/\s/g,''),n+'소운반');assert.match(row.spec,/2\.5톤/);assert.equal(row.qty,2);
  }
  assert.match(linked[8].spec,/인력/);assert.match(linked[9].spec,/1\.0톤/);
  assert.match(linked[10].spec,/콘크리트.*후포/);assert.match(linked[11].spec,/아스콘.*북면/);
  assert.match(linked[12].spec,/80.*13~20/);assert.match(linked[13].name,/다짐/);assert.match(linked[14].name,/나사식/);
  assert.equal(linked[15].rate.source,added.name);assert.match(linked[16].spec,/15mm/);
  assert.match(linked[17].spec,/HI-DR/);assert.match(linked[18].spec,/13SU-50SU/);
  assert.deepEqual(incompatibleAutoLinks({lines:linked}),[]);
 }
});
