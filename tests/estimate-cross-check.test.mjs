import test from 'node:test';
import assert from 'node:assert/strict';
import {planAutoLinks,applyAutoLinks} from '../dist/auto-link.js';
import {meterAudit} from '../dist/meter-audit.js';
import {previewSupplyFees} from '../dist/supply-fees.js';
import {makePrintDocuments} from '../dist/est-print.js';
import {collectPrintEvidence} from '../dist/print-evidence.js';
import {totals,defaultCharges} from '../dist/calc.js';
const item=(id,name,spec,bucket='direct')=>({id,name,spec,bucket,unit:'조',group:'자재대',qty:1,status:'confirmed',factor:1,rate:{name,spec,unit:'조',government:bucket==='government',category:'자재',table:'StuffcDat',library:'base',source:'공사.estx',code:'M'+id,labor:0,material:118000,expense:0,other:0,total:118000}});
const project=lines=>({schema:1,lines,charges:[],mappings:{},title:'신규급수'});
test('원가계산서의 요율 곱셈식에 부동소수점 잔여 숫자를 인쇄하지 않는다',()=>{
 const line=item('a','시험','');
 Object.assign(line.rate,{labor:100000,material:0,total:100000});
 for(const rate of [14.3,5.2,5.8,0.006]){
  const charges=defaultCharges();
  charges.find(c=>c.key==='indirect').rate=rate;
  const doc=makePrintDocuments({...project([line]),charges}).documents.find(d=>d.key==='summary');
  const row=doc.rows.find(r=>r.cells.some(c=>c.value==='간접노무비'));
  assert.ok(row.cells.at(-1).value.endsWith('× '+Number(rate+'e-2')),row.cells.at(-1).value);
 }
});
test('직접공사비와 관급 보호통 중복은 원본 유지, 검토 표시, 선택 후 추가된 중복도 자동 적용 보류',()=>{
 const box=item('a','계량기보호함','D15 x H800'),gov=item('b','계량기보호통','D15×H800mm','government');
 const p=project([box,gov]);
 assert.match(makePrintDocuments(p).reviewLabel,/관급자재/);
 assert.equal(totals(p.lines,[]).grand,236000);
 const pending={...box,rate:null,status:'unmatched'};
 const stale={line:{...pending},rate:box.rate};
 assert.equal(applyAutoLinks(project([pending,gov]),[stale],'a').lines[0].rate,null);
 assert.equal(meterAudit(project([box,{...gov,exclude:true}])).size,0);
 assert.equal(meterAudit(project([box,{...gov,spec:'D20×H800mm'}])).size,0);
});
test('관급 단가는 직접공사비에 자동으로 확정되지 않으며 기존 연결도 확정 출력 보류',()=>{
 const material=item('a','계량기보호통','D20×H800mm');material.rate.government=true;
 const libs=[{name:'공사.estx',id:'base',items:[material.rate],details:[]}];
 const p=project([{...material,status:'unmatched',rate:null}]);
 const [plan]=planAutoLinks(p,libs);
 assert.equal(plan.blocked,true);assert.match(plan.reason,/관급/);
 assert.match(makePrintDocuments(project([material])).reviewLabel,/관급/);
});
test('관급 계량기와 설치 일위의 구경 차이 검사 및 13·15·16 동등 구경과 복수 계량기 허용',()=>{
 const meter=item('a','수도미터','D15mm','government'),work=item('b','계량기 설치','Φ25mm');
 assert.match(makePrintDocuments(project([work,meter])).reviewLabel,/관급자재/);
 for(const spec of ['Φ13mm','D16','15A'])assert.equal(meterAudit(project([meter,{...work,spec}])).size,0);
 assert.equal(meterAudit(project([work,meter,item('c','수도미터','D25','government')])).size,0);
});
test('수량산출서 관급 설치품, 시트 간 충돌은 수수료 자동 확정을 중단하고 사용자 확인 구경 허용',()=>{
 const work={...item('a','계량기 설치','D25','government'),unit:'개',sourceFile:'수량.xlsx'};
 assert.equal(previewSupplyFees(project([work])).canApply,false);
 const p=project([item('b','수도미터','D15','government')]);
 assert.equal(previewSupplyFees(p,{meterConflict:true}).canApply,false);
 assert.equal(previewSupplyFees(p,{meterConflict:true,diameter:20}).canApply,true);
});
test('EST 내 같은 자재 코드의 단가 혼용은 원단가를 유지하고 출력 시 표시',()=>{
 const a=item('a','자재','D20'),b=structuredClone(a);b.id='b';b.rate.total=b.rate.material=117000;
 const p={...project([a,b]),estImport:{}};
 assert.equal(collectPrintEvidence(p).mixedRates.length,1);
 assert.match(makePrintDocuments(p).reviewLabel,/원본 단가 혼용/);
 assert.equal(b.rate.total,117000);
});
import {numberedRemark} from '../dist/est-print.js';
import {estFormulaDisplay} from '../dist/est-formula-display.js';
test('별산 재료는 집계에서 제외해도 설치비 산식에 실제 기준 금액을 보인다',()=>{
 const raw=[{_record:1,Code:'M1',LineData:'\x03110,000\x03 ×1EA = \x06A\x06\x12110,000\x12',GC:110000,SCheck:-2},
  {_record:2,LineData:'   (\x07A\x07\x1a110,000\x1a) × 5% = \x125,500\x12',NC:5500,SCheck:-1}];
 for(const price of [110000,120000]){
  const rows=[{originalRecord:1,qty:1,calculationMode:'vertical',sourceComponent:'material',material:price,amount:{total:price,material:price}},
   {originalRecord:2,kind:'percent',basisValue:price,percent:5,target:'labor',amount:{labor:price/20,total:price/20}}];
  const {rows:display}=estFormulaDisplay({verified:true,raw,calc:{rows},rate:{labor:price/20}});
  assert.equal(display[1].text.trim(),price===110000?'(110,000) × 5% = 5,500':'(120,000) × 5% = 6,000');
  assert.equal(display.at(-1).amount.total,price/20);
 }
});
test('EST 참조는 출력 호표 번호에 맞추고 별도 비고를 보존한다',()=>{
 const rate={bigo:'단산10참조단산2참조\n현장 메모',remark:'단산2참조'};
 assert.equal(numberedRemark(rate,'단가산출',8),'단산9참조\n현장 메모');
 assert.equal(numberedRemark({bigo:'일위23참조'},'일위대가',1),'일위2참조');
 assert.equal(numberedRemark({bigo:'일위1참조단산43참조'},'일위대가',2),'일위3참조');
 assert.equal(rate.remark,'단산2참조');
});
test('표기 단위가 있어도 원본 자재명과 규격 괄호를 유지하며 수량 변경 시에는 현재 산식을 출력한다',()=>{
 for(const unit of ['본','EA','ℓ','회','분','인/개','인/m']){
  const raw=[{_record:1,Code:'M1',SCheck:-2,GC:10,TC:10,LineData:'\x0e소모재\x0e\x13(D20)\x13 \x03100\x03 × 2'+unit+' ÷ 20 = \x1210\x12'}];
  const part={originalRecord:1,material:100,amount:{material:10,total:10},name:'소모재',spec:'D20',sourceComponent:'material',qty:.1};
  const n={raw,calc:{rows:[part]},verified:true,rate:{material:10,total:10}};
  assert.ok(estFormulaDisplay(n).rows.some(r=>r.text.includes('소모재(D20) 100 × 2'+unit)));
  part.qty=.3;part.amount={material:30,total:30};
  assert.ok(!estFormulaDisplay(n).rows.some(r=>r.text.includes('100 × 2'+unit)));
 }
});
