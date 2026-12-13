import test from 'node:test';
import assert from 'node:assert/strict';
import {extractQuantities} from '../dist/workbook.js';
import {applyAutoLinks,planAutoLinks} from '../dist/auto-link.js';
import {designRule} from '../dist/design-matching.js';
import {defaultCharges,totals} from '../dist/calc.js';
import {blockFactor} from '../dist/quantity-blocks.js';
const row=(index,values)=>({index,cells:Object.fromEntries(Object.entries(values).map(([k,v])=>[k,
 {ref:k+index,cached:true,...(typeof v==='object'?v:{value:v})}]))});
const f=(value,formula,type='str')=>({value,formula,type});
const sheet=(...data)=>extractQuantities({name:'수량',rows:[row(1,{A:'구분',B:'공종',C:'규격',F:'산출근거',S:'수량',U:'단위'}),...data]}).rows;
const rate=(name,spec,unit='개')=>({name,spec,unit,category:'자재',material:500,labor:0,expense:0,other:0,total:500,code:'M'+spec});
const project=lines=>({lines,charges:defaultCharges(),mappings:{}});
const plans=(lines,...items)=>planAutoLinks(project(lines),[{id:'db',name:'DB',items}]);
test('원본 오류를 구분하고 참조 경로와 잘못 입력된 수량 행을 보존',()=>{
 const lines=sheet(row(2,{A:'1.토공',B:'되메우기',S:f('#VALUE!','S3*2','e'),U:'㎥'}),
 row(3,{B:'잔토처리',S:f('P[W','S4'),U:'㎥'}),row(4,{B:'모래부설',S:'P[W',U:'㎥'}),
 row(5,{B:'아스콘',F:'표층',I:f('#REF!','#REF!','e'),S:f('#REF!','I5*3','e'),U:'톤'}),
 row(6,{B:'모래부설',S:0,U:'㎥'}),row(7,{B:'빈칸',S:'',U:'㎥'}));
 assert.equal(lines.length,5);
 assert.match(lines[0].quantityError,/S2 → S3 → S4 P\[W/);
 assert.match(lines[3].quantityError,/S5 → I5 → #REF!/);
 assert.ok(lines.slice(0,4).every(l=>l.qty===null&&!l.exclude));
 assert.ok(lines[4].exclude);
 assert.equal(totals(lines,defaultCharges()).missing,4);
});
test('수량 오류는 같은 규격 정상행과 분리하며 적용 직전 오류도 차단',()=>{
 const lines=sheet(row(2,{A:'자재대',B:'PE 소켓',C:'D20',S:f('#REF!','#REF!','e'),U:'개'}),
 row(3,{B:'PE 소켓',C:'D20',S:1,U:'개'}));
 const item=rate('PE 소켓','D20');
 const p=plans(lines,item);
 assert.deepEqual(p.map(x=>x.recommended),[false,true]);
 const edited=structuredClone(lines);edited[1].qty=null;edited[1].quantityError='수량 오류';
 assert.equal(applyAutoLinks(project(edited),p,'test').lines[1].rate,null);
 lines[0].qty=2;
 assert.equal(plans(lines,item)[0].recommended,true);
});
test('구형 자재표의 참조 행과 값이 일치할 때만 규격을 읽고 D150 기본값보다 우선',()=>{
 const data=row(5,{W:'PVC 파이프',X:'D16mm',AH:1,AI:'M'});
 const make=(ref='X5')=>sheet(row(2,{A:'자재대',B:f('PVC 파이프','W5'),F:f('D16mm',ref),S:f(1,'AH5'),U:f('M','AI5')}),data)[0];
 assert.equal(make().spec,'D16mm');
 assert.equal(designRule(make()).spec,'D16mm');
 assert.ok(make('X6').specError);
 assert.equal(plans([make('X6')],rate('PVC 파이프 (수도용)','D150mm','M'))[0].recommended,false);
});
test('산출근거의 층 구분과 시공방식이 해당 행에만 적용됨',()=>{
 const [a,b,c,d]=sheet(row(2,{A:'자재대',B:'아스콘',F:'기층',S:1,U:'톤'}),
 row(3,{B:'아스콘',C:'표층',F:'기층',S:2,U:'톤'}),
 row(4,{A:'포장공',B:'콘크리트포장',F:'인력비빔',S:1,U:'㎥'}),
 row(5,{B:'레미콘타설',F:'인력',S:1,U:'㎥'}));
 assert.equal(designRule(a).spec,'기층용');assert.equal(designRule(b).spec,'표층용');
 assert.ok(designRule(c,null,{scope:true,haul:true}).problem);
 assert.ok(designRule({...c,spec:'B-Type, t=20cm'},null,{scope:true,haul:false}).problem);
 assert.ok(designRule(d).problem);
});
test('고무패킹과 시공 일위 구분, 전압 미기재 및 이종 구경은 보류',()=>{
 const l={id:'1',group:'자재대',name:'고무패킹(플랜지접합)',spec:'D80',qty:2,unit:'개'};
 const r=rate(l.name,'D80㎜');
 assert.equal(plans([l],r)[0].recommended,true);
 for(const edit of [{group:'배관공'},{spec:'D100'},{unit:'M'},{name:'플랜지접합'}])
  assert.equal(plans([{...l,...edit}],r)[0].recommended,false);
 assert.equal(plans([{...l,name:'회전점멸경고등',spec:''}],rate('회전점멸경고등','DC3V','조'))[0].recommended,false);
});
test('보도블록 숫자 규격은 같은 치수행 곱과 일치할 때만 제외',()=>{
 const r=row(9,{M:f(4,'H6'),P:'×',Q:f(2,'N6')});
 assert.ok(blockFactor('보도블럭철거',r,{ref:'AD9',value:8}));
 assert.ok(!blockFactor('보도블럭철거',r,{ref:'AD9',value:9}));
 r.cells.Q.formula='N7';
 assert.ok(!blockFactor('보도블럭철거',r,{ref:'AD9',value:8}));
});
