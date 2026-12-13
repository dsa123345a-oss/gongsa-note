import {extractQuantities} from './workbook.js';

const compact=value=>String(value??'').normalize('NFKC').toLowerCase().replace(/[\s\u200b-\u200d\ufeff]/g,'');
function specKey(value){
 const text=compact(value).replace(/[φø∅]/g,'d');
 const diameter=text.match(/^(?:d|s)?(\d+(?:\.\d+)?)(?:mm|su|a)?$/);
 return diameter?'diameter:'+Number(diameter[1]):text;
}
const productKey=row=>JSON.stringify([compact(row.name),specKey(row.spec)]);
const rowKey=row=>JSON.stringify([productKey(row),compact(row.unit),row.qty===null?'unknown':row.qty,!!row.exclude]);
const isWork=row=>/설치|교체|부설|접합|철거|해체|천공|검사|시험|운반|보수|손료/.test(compact(row.name));
const report=()=>({added:0,corrected:0,sourceSheets:[],warnings:[]});

// Compare only. Never use these aliases to rewrite the imported rows or prices.
function materialKey(row){
 const raw=compact(row.name);
 const name=/^(수도계량기|계량기|수도미터)$/.test(raw)?'수도미터':raw.replace(/^계량기보호통$/,'계량기보호함');
 const text=compact(row.spec).replace(/[φø∅]/g,'d').replace(/[×*]/g,'x');
 const box=name==='계량기보호함'&&text.match(/^((?:d|s)?\d+(?:mm|su|a)?)(?:xh?(\d+)(?:mm)?)?$/);
 const spec=box?specKey(box[1])+'xH'+(box[2]||'800'):specKey(text);
 return JSON.stringify([name,spec]);
}
function materialTotals(rows){
 const totals=new Map();
 for(const row of rows){
  if(row.exclude||row.qty===0)continue;
  const unit=compact(row.unit).replace(/^ea$/,'개');
  const key=JSON.stringify([materialKey(row),unit]);
  const item=totals.get(key)||{row,qty:0,sources:[]};
  item.sources.push(row.source);
  item.qty=item.qty===null||row.qty==null?null:item.qty+row.qty;
  totals.set(key,item);
 }
 return totals;
}
function compareGovernment(selected,other,selectedName,otherName,meta){
 const left=materialTotals(selected),right=materialTotals(other);
 // A split quantity may occupy several lines on one sheet and one on the other.
 for(const [key,a] of left){
  const b=right.get(key);
  if(b&&a.qty!==null&&b.qty!==null&&Math.abs(a.qty-b.qty)<1e-9){
   left.delete(key);right.delete(key);
  }
 }
 if(!left.size&&!right.size)return '';
 if([...left.values(),...right.values()].some(({row})=>/수도미터|계량기/.test(compact(row.name))&&!/보호/.test(compact(row.name))))meta.meterConflict=true;
 const describe=items=>[...items.values()].map(({row,qty,sources})=>
  `${row.name} ${row.spec||'규격 없음'} ${qty===null?'미계산':qty+row.unit} (${sources.join(', ')})`
 ).join(', ')||'해당 항목 없음';
 return `관급자재 규격·수량 확인 — ${selectedName} 기준으로 가져옵니다.\n${selectedName} — ${describe(left)}\n${otherName} — ${describe(right)}`;
}
function checkCostGroups(rows,meta){
 // Installation labor in the direct section is separate from the supplied product.
 const direct=new Map(rows.filter(r=>r.bucket==='direct'&&!r.exclude&&r.qty>0&&!isWork(r)).map(r=>[materialKey(r),r]));
 for(const row of rows){
  if(row.bucket!=='government'||row.exclude||row.qty===0)continue;
  if(/(?:계량기|수도미터)(?:보호통|보호함)?설치/.test(compact(row.name))){
   meta.warnings.push(`관급자재에 작업비가 있습니다. ${row.name} (${row.source})의 원본 참조를 확인하세요.`);
   continue;
  }
  const same=direct.get(materialKey(row));
  if(same)meta.warnings.push(`${row.name} ${row.spec} 자재비가 직접공사비(${same.source})와 관급자재(${row.source})에 모두 있습니다. 중복 여부를 확인하세요.`);
 }
}

// The selected quantity sheet remains authoritative for its existing rows.
// Only explicitly grouped government materials are read from other sheets.
export function supplementGovernmentQuantities(sheets,selectedIndex,quantity=extractQuantities(sheets[selectedIndex])){
 if(!Array.isArray(sheets)||!Number.isInteger(selectedIndex)||!sheets[selectedIndex])throw Error('관급자재를 확인할 수량 시트를 선택하세요.');
 const result=structuredClone(quantity),meta=report();
 if(!Array.isArray(result.rows))throw Error('수량 시트의 내역을 확인하세요.');
 const selected=result.rows.filter(row=>row.bucket==='government');
 if(selected.length&&(result.governmentSupplement?.added||result.governmentSupplement?.corrected))return result;
 result.governmentSupplement=meta;
 const byProduct=new Map();
 for(const [index,sheet] of sheets.entries()){
  if(index===selectedIndex)continue;
  let rows;
  try{rows=extractQuantities(sheet).rows.filter(row=>row.bucket==='government');}
  catch{meta.warnings.push(`${sheet.name||index+1+'번 시트'}의 관급자재를 읽지 못했습니다. 원본 시트를 확인하세요.`);return result;}
  if(!rows.length)continue;
  if(selected.length){
   const warning=compareGovernment(selected,rows,sheets[selectedIndex].name,sheet.name,meta);
   if(warning)meta.warnings.push(warning);
   continue;
  }
  meta.sourceSheets.push(sheet.name);
  const products=new Map();
  for(const row of rows){const key=productKey(row);if(!products.has(key))products.set(key,[]);products.get(key).push(row);}
  for(const [key,items] of products){
   const signature=items.map(rowKey).sort().join('\n'),previous=byProduct.get(key);
   if(previous&&previous.signature!==signature){
    meta.warnings.push(`${items[0].name} (${items[0].spec||'규격 없음'}): ${previous.sheet}와 ${sheet.name}의 관급 수량·단위 또는 행 개수가 다릅니다. 관급자재를 자동 보충하지 않았습니다.`);
   }else if(!previous)byProduct.set(key,{signature,rows:items,sheet:sheet.name});
  }
 }
 if(selected.length){
  checkCostGroups(result.rows,meta);
  return result;
 }
 meta.sourceSheets=[...new Set(meta.sourceSheets)];
 if(meta.warnings.length)return result;
 const additions=[...byProduct.values()].flatMap(entry=>entry.rows),used=new Set(),corrections=[];
 for(const row of additions){
  const matches=result.rows.map((current,index)=>({current,index})).filter(({current,index})=>!used.has(index)&&!isWork(current)&&rowKey(current)===rowKey(row));
  if(matches.length>1){
   meta.warnings.push(`${row.name} (${row.spec||'규격 없음'}): 선택한 시트에 같은 자재가 여러 행 있어 관급 행을 구분하지 못했습니다. 관급자재를 자동 보충하지 않았습니다.`);
   return result;
  }
  if(matches.length){const index=matches[0].index;used.add(index);corrections.push({index,row});}
 }
 for(const {index,row} of corrections){
  const current=result.rows[index];
  // Keep the chosen sheet's original quantity, formulas, source cells and ID.
  result.rows[index]={...current,bucket:'government',group:row.group,governmentSupplement:{source:row.source,previousBucket:current.bucket,previousGroup:current.group}};
  meta.corrected++;
 }
 const correctedRows=new Set(corrections.map(entry=>entry.row));
 for(const row of additions){
  if(correctedRows.has(row))continue;
  result.rows.push(structuredClone(row));meta.added++;
 }
 const unknown=additions.filter(row=>row.qty===null);
 if(additions.length)checkCostGroups(result.rows,meta);
 if(unknown.length)meta.warnings.push(`관급자재 ${unknown.length}행의 수량 수식이 미계산입니다. 행과 원본 수식은 가져왔으며 수량을 확인해야 합니다.`);
 return result;
}
