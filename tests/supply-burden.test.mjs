import test from 'node:test';
import assert from 'node:assert/strict';
import {applySupplyBurden,previewSupplyBurden} from '../dist/supply-burden.js';
import {applySupplyFees} from '../dist/supply-fees.js';
import {totals,synchronizeLinkedCosts,defaultCharges,bidPercent} from '../dist/calc.js';
import {validateProject} from '../dist/project-data.js';
import {costSheet} from '../dist/cost-sheet.js';
import {prepareContractor} from '../dist/workflow-core.js';
import {addSeparateCost,setSeparateUnitPrice} from '../dist/estimate-footer.js';
import {planAutoLinks} from '../dist/auto-link.js';

const rate=(d,n)=>({code:'U'+d,name:'분 담 금',spec:'Φ'+d+'mm',unit:'개',category:'일위대가',labor:0,material:0,expense:n,other:0,total:n,source:'업무 DB',id:'rate'+d});
const db=[{items:[rate(13,58000),rate(20,164000),rate(25,264000),rate(75,2954000),rate(100,5013000),{...rate(101,11029000),spec:'Φ100mm이상'},{...rate(13,13000),category:'내역단가'}]}];
const meter=(spec,qty=1,extra={})=>({name:'수도미터',group:'관급자재대',id:crypto.randomUUID(),spec,qty,unit:'개',bucket:'government',status:'confirmed',rate:{labor:0,expense:0,material:100,other:0,total:100},...extra});
const base=(...lines)=>({schema:1,title:'일반 신규급수',workType:'new',charges:defaultCharges(),lines});
const owned=p=>p.lines.filter(l=>l.burdenDiameter);
const burden=p=>costSheet(p).rows.filter(r=>r.name==='원인자부담금');
const sync=p=>synchronizeLinkedCosts(validateProject(JSON.parse(JSON.stringify(p))));

test('여러 구경의 관급 수도미터만 개수대로 적용하고 수수료와 도급액은 유지',()=>{
 const p=applySupplyFees(base(meter('D15'),meter('15mm'),meter('D20'),meter('D75',5,{exclude:true}),meter('D20',4,{name:'계량기보호함'}),meter('D20',3,{name:'계량기 설치'}),meter('D20',3,{bucket:'direct',group:'배관공'}))).project;
 const before=totals(p.lines,p.charges);
 const a=applySupplyBurden(p,db);
 assert.equal(a.report.total,280000);
 assert.deepEqual(owned(a.project).map(l=>[l.burdenDiameter,l.qty,l.rate.code]),[[15,2,'U13'],[20,1,'U20']]);
 const q=sync(applySupplyBurden(a.project,db).project),t=totals(q.lines,q.charges);
 assert.equal(burden(q).length,1);assert.equal(burden(q)[0].amount,280000);
 assert.equal(t.grand-before.grand,280000);assert.equal(t.contract,before.contract);
 assert.equal(t.fees,297000);assert.equal(t.direct,before.direct);
 assert.deepEqual(t.charges,before.charges);
 assert.equal(bidPercent({...owned(q)[0],bidPercent:95}),100);
 assert.equal(owned(prepareContractor(q,{mode:'custom',percent:95}).project).length,0);
});
test('관급 계량기 개수 수정과 제외, 새 구경 추가 후 다시 계산',()=>{
 const p=applySupplyBurden(base(meter('D15',2),meter('D20')),db).project;
 p.lines[0].qty=6;p.lines[1].exclude=true;
 const q=sync(p);assert.equal(burden(q)[0].amount,348000);
 q.lines.unshift(meter('D25'));
 assert.match(totals(q.lines,q.charges).warnings.join(' '),/다시 계산/);
 const r=sync(applySupplyBurden(q,db).project);
 assert.equal(burden(r)[0].amount,612000);assert.equal(owned(r).length,2);
});
test('D100 이상과 DB에 없는 구경은 단가 직접 입력 전 미확정이며 자동연결 대상에서 제외',()=>{
 const p=applySupplyBurden(base(meter('D100',2),meter('D150'),meter('D80'),meter('D20')),db).project;
 assert.equal(totals(p.lines,p.charges).missing,3);
 assert.equal(planAutoLinks(p,[]).length,0);
 assert.equal(owned(p).filter(l=>l.manualSeparate).length,3);
 p.lines=p.lines.map(l=>l.manualSeparate?setSeparateUnitPrice(l,1000):l);
 const q=sync(applySupplyBurden(p,db).project);
 assert.equal(burden(q)[0].amount,168000);assert.equal(totals(q.lines,q.charges).missing,0);
});
test('구경 확대·복합건축물·긴급보수·EST·기존 부담금은 보존',()=>{
 const p=base(meter('D20'));
 for(const x of [{...p,quantityFile:'구경 확대.xlsx'},{...p,title:'복합 건축물 급수'},{...p,workType:'emergency'},{...p,estImport:{}},addSeparateCost(p,'원인자부담금').project,{...p,charges:[{name:'분 담 금'}]}]){
  const r=applySupplyBurden(x,db);assert.equal(r.project,x);assert.equal(r.report.canApply,false);
 }
});
test('미계산·부분 구경·설치 작업·충돌 자료를 임의 부과하지 않음',()=>{
 for(const m of [meter('',1),meter('D20',null),meter('D20',1.5),meter('D20×15')]){
  assert.equal(previewSupplyBurden(base(meter('D15'),m),db).canApply,false);
 }
 assert.equal(previewSupplyBurden(base(meter('D20',1,{name:'계량기 설치'})),db).canApply,false);
 assert.equal(previewSupplyBurden(base(meter('D20')),db,{meterConflict:true}).canApply,false);
 assert.equal(previewSupplyBurden(base(meter('D20')),[]).manual,true);
 assert.equal(previewSupplyBurden(base(meter('D20')),[...db,{items:[rate(20,1000)]}]).manual,true);
});

