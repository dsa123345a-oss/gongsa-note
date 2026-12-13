import test from 'node:test';
import assert from 'node:assert/strict';
import {totals,synchronizeLinkedCosts} from '../dist/calc.js';
import {validateProject,collectEvidence} from '../dist/project-data.js';
import {makePrintDocuments} from '../dist/est-print.js';
import {withBidLines} from '../dist/bid-core.js';
import {editCostCharge} from '../dist/cost-edit.js';
import {reverseContract} from '../dist/work-core.js';

const line=(id,labor,bucket='direct')=>({id,name:id,spec:'',group:'토공',unit:'m',factor:1,qty:1,status:'confirmed',bucket,rate:{name:id,labor,material:0,expense:0,other:0,total:labor}});
function legacy(){
 return validateProject({schema:1,title:'원본',lines:[line('base',1000),line('waste',100,'waste'),line('government',500,'government')],
  charges:[{name:'부가가치세',key:'vat',base:'fixed',fixed:111,rate:10,estSource:{amount:111}}],
  estImport:{fixedCharges:[{name:'부가가치세',original:111}],comparisons:[{name:'도급예정액',imported:1211,difference:0}]}});
}
test('EST 원본 부가세 보존, 관급 제외, 수량 및 폐기물 변경 시 자동 요율 복원',()=>{
 const p=legacy();p.lines[2].qty=5;
 assert.equal(totals(p.lines,p.charges).contract,1211);
 assert.equal(totals(p.lines,p.charges).grand,3711);
 p.lines[1].qty=2;
 assert.equal(totals(p.lines,p.charges).contract,1320);
 const next=synchronizeLinkedCosts(p);assert.equal(next.charges[0].base,'contractBeforeVat');
 next.lines[0].qty=2;assert.equal(totals(next.lines,next.charges).contract,2420);
 next.lines[0].qty=next.lines[1].qty=1;assert.equal(totals(next.lines,next.charges).contract,1210);
});
test('낙찰률 적용과 단가 변경 후 과세표준 추적, 명시적으로 입력한 수동 정액은 별도',()=>{
 const p=legacy();const b=withBidLines(p,p.lines.map((l,i)=>i?l:{...l,bidPercent:95}));
 assert.equal(totals(b.lines,b.charges).contract,1155);
 p.lines[0]=line('base',2020);assert.equal(totals(p.lines,p.charges).contract,2332);
 p.charges[0]=editCostCharge(p.charges[0],'fixed',103);
 assert.equal(totals(p.lines,p.charges).contract,2223);
});
test('원본의 고정 부가세가 새 목표 도급액 역산에 개입하지 않는다',()=>{
 const p=legacy();p.charges.unshift({key:'profit',name:'이윤',base:'profitBase',rate:15});
 const result=reverseContract(p,1300);
 assert.equal(result.actual,1300);assert.equal(result.project.charges[1].base,'contractBeforeVat');
});
const rows=(bundle,key)=>bundle.documents.find(d=>d.key===key).rows.map(r=>r.cells.map(c=>c.value));
function fixture(){
 const rate={code:'E1',table:'MachTitleDat',source:'원본',library:'db',name:'굴삭기',spec:'0.2㎥',unit:'hr',category:'장비',labor:59020,material:8324,expense:13873,total:81217,other:0,machineBasis:[{Index:1,TC:1/8*16/12*25/20,Name:'1/8*16/12*25/20'}]};
 const raw=[{TitleCode:'E1',Code:'E1',TC:81217,NC:59020,GC:8324,JC:13873},
  {Index:-3,Name:'손료',Unite:'원',Ratio:0,TU:66538000,GN:2085,JC:13873.1,TC:13873.1},
  {Index:-2,Name:'주연료',TU:1376,GN:5,GC:6880,TC:6880},
  {Index:-2,Name:'잡품',TU:6880,GN:21,Unite:'%',GC:1444.8,TC:1444.8},
  {Index:-1,Name:'운전원',NCGasu:1,TU:283297,GN:1,NC:59020.2,TC:59020.2}].map((r,i)=>({...r,_record:i}));
 const library={id:'db',name:'원본',items:[rate],details:[['MachMainDat:E1',raw]]};
 const lines=['labor','material','expense'].map(k=>({...line(k,0),rate:{...rate,labor:0,material:0,expense:0,[k]:rate[k],total:rate[k],sourceComponent:k,machineBasis:undefined}}));
 return {p:{schema:1,title:'장비 시험',lines,charges:[]},library};
}
test('세 비목의 장비 원가를 한 번만 인쇄하고 파일 재개방 후에도 손료·운전사·잡품 식을 복원한다',()=>{
 const {p,library}=fixture();const initial=makePrintDocuments(p,[library]);
 const a=rows(initial,'machines');assert.equal(rows(initial,'machineSummary').length,1);
 assert.deepEqual(a[0].slice(3,7),['81,217','59,020','8,324','13,873']);
 assert.match(a[1][2],/2,085 × 10\^\(-7\)/);assert.match(a[3][2],/21%/);assert.match(a[4][2],/1\/8/);
 p.evidence=collectEvidence(p,[library]);assert.deepEqual(rows(makePrintDocuments(JSON.parse(JSON.stringify(p)),[]),'machines'),a);
});
test('장비 구성 불일치는 같은 이름으로 합치거나 잘못된 곱셈식으로 표시하지 않는다',()=>{
 const {p,library}=fixture();p.lines[1].rate.material=p.lines[1].rate.total=7999;
 const b=makePrintDocuments(p,[library]);assert.equal(rows(b,'machineSummary').length,2);
 assert.match(b.reviewLabel,/장비 근거 불일치/);assert.ok(rows(b,'machines').some(r=>r[0]?.includes('산식 확인 필요')&&r[0].includes('7,999원')&&r[0].includes('8,324원')));
 assert.equal(b.totals.direct,80892);
});
test('일위대가 백분율 행의 합계 단가 칸에 실제 기준금액을 출력한다',()=>{
 const l=line('설치',1020);Object.assign(l.rate,{category:'일위대가',code:'U1',components:[{name:'배관공',qty:1,labor:1000},{kind:'percent',name:'기구손료',basis:'labor',target:'labor',percent:2,scope:'all'}]});
 const b=makePrintDocuments({title:'시험',lines:[l],charges:[]});
 assert.deepEqual(rows(b,'units').find(r=>r[1]==='기구손료').slice(5,7),['1,000','20']);
});
test('같은 자재 코드가 재사용돼도 일치하는 규격의 견적과 비고만 저장하며 불명확하면 비운다',()=>{
 const rate={...line('자재',0).rate,code:'M1',spec:'D20',unit:'개',category:'자재',table:'StuffcDat',library:'db',source:'이전',material:200,total:200};
 const p={title:'시험',lines:[{...line('a',0),rate}],charges:[]};
 const quote={Code:'M1',Name:'자재',Size:'D20',Unite:'개',TC:200,Cost1:200,Page1:'자료집 7',Bigo:'검증'};
 const lib={id:'db',name:'이전',items:[rate],tables:[{name:'StuffcDat.dat',rows:[{...quote,Size:'D15',Cost1:300},quote]}]};
 p.evidence=collectEvidence(p,[lib]);
 const m=rows(makePrintDocuments(JSON.parse(JSON.stringify(p)),[]),'materials')[0];
 assert.equal(m[4],'200');assert.equal(m[5],'자료집 7');assert.equal(m.at(-1),'검증');
 lib.tables[0].rows.push({...quote,Cost1:500});delete p.evidence;
 assert.equal(rows(makePrintDocuments(p,[lib]),'materials')[0][4],'');
});
test('내역 행에서 장비를 직접 참조한 경우도 장비 산식을 복원한다',()=>{
 const {p,library}=fixture();
 const {machineBasis,...rate}=library.items[0];
 p.lines=[{...line('direct',0),rate:{...rate,category:'내역단가',table:'EstMainDat'}}];
 const b=makePrintDocuments(p,[library]);
 assert.equal(b.reviewLabel,'');assert.equal(rows(b,'machines')[0][3],'81,217');
 assert.match(rows(b,'machines')[3][2],/21%/);
});
