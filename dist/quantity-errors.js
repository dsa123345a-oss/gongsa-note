// Trace invalid cached Excel results for display only. Do not evaluate the
// broken formula, infer a quantity from another job or substitute zero.
export function quantityDiagnosis(sheet){
 let cells;
 function trace(c,seen){
  if(!c?.ref||seen.has(c.ref)||seen.size>=40)return '';
  seen.add(c.ref);
  const text=String(c.value??'').trim();
  const formula=String(c.formula||'').replace(/"(?:[^"]|"")*"/g,'').replaceAll('$','');
  const bad=c.type==='e'||c.calculationError||text!==''&&!Number.isFinite(Number(text));
  if(!bad)return '';
  const direct=formula.match(/(?:'[^']+'!|[가-힣A-Za-z0-9_.]+!)?#REF!/i);
  if(direct)return c.ref+' → '+direct[0];
  if(formula&&!/[!:]/.test(formula)){
   cells??=new Map(sheet.rows.flatMap(r=>Object.values(r.cells).map(v=>[v.ref,v])));
   for(const m of formula.matchAll(/\b[A-Z]{1,3}[1-9]\d*\b/gi)){
    const next=cells.get(m[0].toUpperCase());
    if(!next||next.type!=='e'&&!next.calculationError&&c.value==='#REF!')continue;
    const child=trace(next,seen);
    if(child)return c.ref+' → '+child;
   }
  }
  return c.ref+' '+(c.calculationError||text.slice(0,60)||'계산값 없음');
 }
 return q=>{
  const where=sheet.name+'!'+(trace(q,new Set())||q.ref);
  if(q.value==='#REF!')return '원본 참조 끊김 · '+where;
  if(q.value==='#VALUE!')return '원본 계산값 오류 #VALUE! · '+where;
  if(q.type==='e')return '원본 엑셀 오류 · '+where;
  if(q.calculationError)return q.calculationError+' · '+sheet.name+'!'+q.ref;
  if(String(q.value??'').trim())return '수량에 숫자가 아닌 값 · '+where;
  return '수량 수식 미계산 · '+where;
 };
}
