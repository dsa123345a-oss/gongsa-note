import {amount,appliedRate} from './calc.js';
import {costSheet} from './cost-sheet.js';

const precision=new Intl.NumberFormat('ko-KR',{maximumFractionDigits:6,useGrouping:false});
const rounded=v=>v==null?0:Number(precision.format(v));
const text=v=>String(v??'').replace(/[\u0000-\u0008\u000b-\u001f]/g,'');
const label=v=>text(v).replace(/\s/g,'');
const costs=r=>[r?.total,r?.labor,r?.material,(r?.expense||0)+(r?.other||0)].map(rounded);
const numeric=v=>typeof v==='number'?v:v===''?0:/^-?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(v)?Number(v.replaceAll(',','')):NaN;

// Preserve independent source values. Never infer a row from its printed amount.
export function outputReference(project,cs=costSheet(project).rows.filter(r=>r.visible),documents=[]){
 const estimate=[];
 for(const l of project.lines){
  if(l.level||l.exclude)continue;
  const units=costs(appliedRate(l)),values=costs(amount(l));
  estimate.push({id:l.id,name:text(l.name),spec:text(l.spec),qty:rounded(l.qty),unit:text(l.unit),
   prices:units.flatMap((v,i)=>[v,values[i]])});
 }
 const summary=cs.map(r=>({id:r.id,name:r.name,amount:rounded(r.amount)}));
 const evidence=documents.filter(d=>!['summary','groups','estimate'].includes(d.key)&&d.rows.length).map(d=>({
  key:d.key,title:d.title,rows:d.rows.map(r=>{
   const values=Array(d.widths.length).fill('');let i=0;
   for(const c of r.cells){values[i]=text(c.value);i+=c.span||1;}
   return values;
  })
 }));
 return {estimate,summary,evidence};
}

function pageValues(page,row){
 const values=[];
 for(const c of row.cells){
  const ops=page.ops.slice(c.opStart,c.opStart+c.opCount);
  if(ops.length!==c.opCount||ops.some(o=>o.type!=='text'||!(o.x>=c.x&&o.x<=c.x+c.width&&o.y>=row.y-1&&o.y<=row.y+row.height+1)))return null;
  values[c.nativeColumn]=ops.map(o=>o.text).join('\n');
 }
 return values;
}
function differences(expected,cells,cost){
 if(!cells)return '행 위치';
 if(cost){
  if(label(cells[3])!==label(expected.name))return '비목명';
  if(numeric(cells[5])!==expected.amount)return '금액';
 }else{
  if(label(cells[2])!==label(expected.name))return '품명';
  if(label(cells[3])!==label(expected.spec))return '규격';
  if(numeric(cells[4])!==expected.qty)return '수량';
  if(label(cells[5])!==label(expected.unit))return '단위';
  for(let i=0;i<8;i++)if(numeric(cells[6+i])!==expected.prices[i])
   return ['합계','노무비','재료비','경비'][i>>1]+(i%2?' 금액':' 단가');
 }
 return '';
}
// Native EST headings and closing totals have no lineId. Keep a separate
// immutable copy before pagination and detect losses in either output.
export function closingReference(native){
 return native.sheets.slice(1).map((sheet,index)=>{
  const rows=[];
  for(const row of sheet.rows.slice(sheet.header.length)){
   if(row.lineId!=null)continue;
   const cols=index?[7,9,11,13]:[6,7,8,9];
   row.closingIndex=rows.length;
   rows.push({name:row.values[2],cols,amounts:cols.map(c=>numeric(row.values[c]??''))});
  }
  return {key:index?'estimate':'groups',name:sheet.name,rows};
 });
}
export function verifyOutput(ref,{sheets,pages,sections},report=(_level,category,message)=>{throw Error(category+' · '+message);}){
 for(const doc of ref.closing||[]){
  // If the entire estimate is missing its line checks already report that loss.
  if(doc.key==='estimate'&&ref.estimate.length&&!(sheets?sheets.some(s=>s.name===doc.name):pages.some(p=>p.document===doc.key)))continue;
  if(!sections.includes(doc.key))continue;
  const rows=sheets?sheets.filter(s=>s.name===doc.name).flatMap(s=>s.rows.filter(r=>r.closingIndex!=null).map(r=>r.values)):
   pages.filter(p=>p.document===doc.key).flatMap(p=>p.grid.rows.filter(r=>r.closingIndex!=null).map(r=>pageValues(p,r)));
  const fail=why=>report('error',(sheets?'엑셀':'PDF')+' 소계',doc.name+' · '+why+' 불일치로 출력할 수 없습니다.');
  if(rows.length!==doc.rows.length){fail('행 수');continue;}
  for(const [i,refRow] of doc.rows.entries()){
   const cells=rows[i];
   if(!cells||label(cells[2])!==label(refRow.name)||refRow.cols.some((c,j)=>numeric(cells[c]??'')!==refRow.amounts[j])){
    fail((i+1)+'번째 소계·정산 행 '+(refRow.name||''));break;
   }
  }
 }
 for(const doc of ref.evidence||[]){
  if(!sections.includes(doc.key))continue;
  const rows=sheets?sheets.filter(s=>s.name===doc.title).flatMap(s=>s.rows.filter(r=>r.evidenceBody).map(r=>r.values)):
   pages.filter(p=>p.document===doc.key).flatMap(p=>p.grid.rows.filter(r=>!r.header&&!r.filler).map(r=>pageValues(p,r)));
  const fail=why=>report('error',(sheets?'엑셀':'PDF')+' 산출근거',doc.title+' · '+why+' 불일치로 출력할 수 없습니다.');
  if(rows.length!==doc.rows.length){fail('행 수 '+rows.length+' / '+doc.rows.length);continue;}
  for(const [index,expected] of doc.rows.entries()){
   const cells=rows[index];
   const column=expected.findIndex((v,i)=>{
    const actual=cells?.[i];
    if(typeof actual!=='number')return label(actual)!==label(v);
    return !v||actual!==(v.endsWith('%')?numeric(v.slice(0,-1))/100:numeric(v));
   });
   if(!cells||column>=0){fail((index+1)+'행 '+(column<0?'위치':(column+1)+'열'));break;}
  }
 }
 for(const key of ['summary','estimate']){
  if(!sections.includes(key))continue;
  const cost=key==='summary',field=cost?'costId':'lineId',sheetName=cost?'원가계산서':'내역서';
  const pending=new Map(ref[key].map(r=>[r.id,r]));
  function fail(r,why){
   report('error',(sheets?'엑셀':'PDF')+(cost?' 원가':' 내역'),r.name+' · '+why+' 불일치로 출력할 수 없습니다.',cost?null:r.id,cost?r.id:null);
  }
  if(pending.size!==ref[key].length){fail({name:sheetName},'원본 행 번호 중복');continue;}
  function check(row,page){
   const id=row[field];if(id==null)return;
   const item=pending.get(id);
   if(!item){fail({id,name:sheetName},'중복 또는 미등록 행');return;}
   pending.delete(id);
   const diff=differences(item,page?pageValues(page,row):row.values,cost);
   if(diff)fail(item,diff);
  }
  if(sheets){
   for(const sheet of sheets)if(sheet.name===sheetName)for(const row of sheet.rows)check(row);
  }else{
   for(const page of pages)if(page.document===key)for(const row of page.grid.rows)check(row,page);
  }
  for(const item of pending.values())fail(item,'행 누락');
 }
}
