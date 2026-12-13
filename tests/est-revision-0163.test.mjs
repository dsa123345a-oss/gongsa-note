import test from 'node:test';
import assert from 'node:assert/strict';
import {projectFromEst} from '../dist/est-project.js';
import {synchronizeLinkedCosts as sync,totals} from '../dist/calc.js';
import {estMode,beginEstRevision,markUnused} from '../dist/est-revision.js';
import {reverseContract} from '../dist/work-core.js';
import {releaseContractRounding,resetCostSheet,editCostCharge} from '../dist/cost-edit.js';
import {printExcelSheets} from '../dist/print-excel.js';
import {validateProject} from '../dist/project-data.js';

const sum=p=>totals(p.lines,p.charges);
const item=(p,k)=>sum(p).charges.find(c=>c.key===k);
const row=(key,qty,price)=>({Name:'인력',Code:key,Unite:'인',GN:qty,TU:price,NU:price,TC:qty*price,NC:qty*price});
function fixture({profit=13700,rate=13.69,standard=15,extra=[],safety,manage=6000}={}){
 const table=[row('L1',10,10000),...extra].map((r,i)=>({...r,_record:i}));
 const costs=[{Name:'직접노무비',Cost:100000},{Name:'간접재료비',Cost:0},
 ...(safety?[safety]:[]),
 {Name:'일반관리비',Gubun:'E',Cost:manage,Youl:'6%',VSusic:'D × 0.06'},
 {Name:'이윤',Gubun:'F',Cost:profit,Youl:rate+'%',Biul:standard+'%',VSusic:'(B+C+E) × '+rate/100},
 {Name:'부가가치세',Gubun:'I',Cost:11970,Youl:'10%',VSusic:'(G+H) × 0.1'}];
 return projectFromEst({name:'시험.estx',version:'7',id:'src',items:[],details:[],tables:[{name:'EstMainDat.dat',rows:table}]},[{index:7,rows:costs}]);
}
test('수량·단가·행 추가·삭제 시 원본 고정 이윤과 일반관리비를 풀고 부가세까지 계산',()=>{
 for(const edit of [p=>p.lines[0].qty=20,p=>{p.lines[0].rate.total=p.lines[0].rate.labor=20000;},
  p=>p.lines.push({...structuredClone(p.lines[0]),id:'new'}),p=>p.lines.pop()]){
  const p=fixture({manage:6500}),source=structuredClone(p.estImport.originalDetails);
  assert.equal(estMode(sync(p)),'source');assert.equal(item(p,'profit').amount,13700);
  edit(p);const q=sync(p),d=q.lines.length?200000:0;
  assert.equal(estMode(q),'revision');assert.deepEqual(q.estImport.originalDetails,source);
  assert.equal(item(q,'profit').rate,15);assert.equal(item(q,'profit').amount,d?31800:0);
  assert.equal(item(q,'management').amount,d?12000:0);
  assert.equal(item(q,'vat').amount,d?24380:0);
  assert.equal(sum(q).contract,sum(p).contract);
  assert.equal(sum(validateProject(JSON.parse(JSON.stringify(q)))).contract,sum(q).contract);
 }
});
test('원본에 정확하게 적용된 일반 요율은 유지하고 사용자의 새 정액을 덮어쓰지 않음',()=>{
 const p=fixture({profit:10600,rate:10});p.lines[0].qty=11;
 assert.equal(item(p,'profit').rate,10);assert.equal(item(p,'profit').amount,11660);
 const q=fixture();q.charges[1]=editCostCharge(q.charges[1],'fixed',7200);q.lines[0].qty++;
 assert.equal(item(q,'profit').amount,7200);
});
test('음수·기본율 초과 이윤은 원본 요율을 표시하고 검토용 출력, 설계변경하면 기본율 복원',()=>{
 for(const rate of [-56.41,36.35]){
  const p=fixture({profit:rate<0?-59800:38532,rate}),r=printExcelSheets(p,[]);
  assert.match(r.bundle.reviewLabel,/음수 이윤|기본율 초과 이윤/);
  assert.equal(r.sheets[0].rows.find(x=>x.costId==='charge:profit').values[6],rate/100);
  assert.ok(r.pages.every(pg=>pg.ops.some(o=>o.text?.includes('검토용'))));
  const q=sync(beginEstRevision(p));assert.equal(item(q,'profit').amount,15900);assert.equal(item(q,'profit').rate,15);
  assert.equal(printExcelSheets(q,[]).bundle.reviewLabel,'');
 }
});
test('기본 이윤율이 없는 정액을 임의의 요율로 바꾸지 않음',()=>{
 const p=fixture({standard:'미상'});p.lines[0].qty++;
 assert.match(printExcelSheets(p,[]).bundle.reviewLabel,/기본 이윤율 미확인/);
});
test('산업안전보건관리비는 재료비와 직접노무비에 비율·배수를 적용하고 마지막에 한 번 절사',()=>{
 const p=fixture({safety:{Name:'산업안전보건관리비',Cost:3708,Youl:'3.09%',Gubun:'14',VSusic:'(A + 4) × 0.0309 × 1.2'}});
 assert.equal(item(p,'safety').amount,3708);p.lines[0].qty=12.5;
 assert.equal(item(p,'safety').amount,4635);assert.equal(item(p,'safety').formula,'(A + [4]) * R * 1.2');
});
test('수량 공란·저장액 0원만 선택 제외 가능, 금액 공란은 계속 미확정, 원본 보존',()=>{
 const p=fixture({extra:[{Name:'수량 미입력',TC:0,NC:0},{Name:'금액도 미입력'}]});
 assert.equal(sum(p).missing,2);
 const q=sync(markUnused(p,p.lines.map(l=>l.id)));
 assert.equal(sum(q).missing,1);assert.equal(estMode(q),'source');
 assert.equal(q.lines[1].estUnused,true);assert.equal(q.lines[2].exclude,undefined);
 assert.equal(sum(markUnused(q,[])).missing,2);assert.equal(sum(p).missing,2);
});
test('원가 초기화 후 도급액 자리맞춤은 다음 내역 변경에서 다시 풀림',()=>{
 const p=resetCostSheet(fixture()),target=Math.floor(sum(p).contract/10000)*10000;
 const q=reverseContract(p,target).project;
 assert.equal(sum(q).contract,target);
 q.lines[0].qty=12;
 assert.equal(item(q,'profit').adjustment,undefined);
 assert.equal(sum(q).contract,sum(resetCostSheet(q)).contract);
 assert.equal(estMode(q),'revision');
});

test('현재 요율로 초기화하면 일반관리비 6% 유지, 기본 요율 초기화는 8%',()=>{
 const p=fixture(),q=releaseContractRounding(p);
 assert.equal(item(q,'management').rate,6);
 assert.equal(item(resetCostSheet(p),'management').rate,8);
 const rounded=reverseContract(q,130000).project;
 assert.equal(sum(rounded).contract,130000);
 assert.equal(sum(releaseContractRounding(rounded)).contract,sum(q).contract);
 assert.equal(estMode(p),'source');
});
