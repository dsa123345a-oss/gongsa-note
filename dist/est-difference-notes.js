// Describe discrepancies without manufacturing detail rows or changing accounting scopes.
const key=s=>String(s||'').replace(/\s/g,'');
const won=n=>n.toLocaleString('ko-KR')+'원';
export function estDifferenceNotes(report,rows,groups){
 const diff=report.comparisons.filter(c=>c.difference);
 if(!diff.length)return [];
 const notes=[],delta=name=>diff.find(c=>c.name===name);
 const direct=delta('직접공사비'),government=delta('관급자재대');
 const cutoff=rows.findIndex(r=>r.LinkIndex===54&&key(r.Name)==='순공사비');
 const group=name=>groups.filter(g=>key(g.name)===name);
 const waste=group('폐기물처리비').reduce((n,g)=>n+g.amount,0);
 if(direct&&report.costTable==null){
  notes.push('순공사비 저장 합계 '+won(direct.original)+' · 하위 내역 '+won(direct.imported)+' · 해당 내역과 일치하는 원가계산서가 없어 제경비를 반영하지 못한 부분합입니다.');
 }
 if(direct&&waste>0&&direct.difference===-waste&&cutoff>=0&&rows.slice(0,cutoff).some(r=>key(r.Name).includes('폐기물처리'))){
  notes.push('순공사비 앞의 폐기물처리비 '+won(waste)+'과 직접공사비 차액이 같습니다. 원가계산서에도 별도로 계상됐는지 확인하세요. 공사노트는 별도 비용으로 한 번만 반영합니다.');
 }
 if(government&&waste>0&&government.difference===-waste){
  notes.push('관급자재대 차액이 별도로 잡힌 폐기물처리비 '+won(waste)+'과 같습니다. 관급 소계에 같은 금액이 포함됐는지 확인하세요.');
 }
 for(const c of diff.filter(c=>['현장점검비','폐기물처리비','관급자재대','수수료','원인자부담금'].includes(c.name))){
  if(!group(c.name).length&&c.original)notes.push(c.name+' '+won(c.original)+'이 원가계산서에만 있고 세부내역 근거를 찾지 못해 자동 추가하지 않았습니다.');
  else notes.push(c.name+' 원가계산서 '+won(c.original)+' · 세부내역 '+won(c.imported)+' · 세부내역을 반영했습니다. 적용 범위를 확인하세요.');
 }
 if(report.referenceOnly){
  const name={labor:'노무비',material:'재료비',expense:'경비',other:'기타'};
  notes.push('저장 순공사비 대비 하위 내역 차액 · '+report.referenceOnly.split.filter(x=>x.difference).map(x=>name[x.key]+' '+won(x.difference)).join(' / '));
 }
 const contract=delta('도급예정액')?.difference||0,grand=delta('총공사비')?.difference||0;
 const separate=diff.filter(x=>['수수료','원인자부담금','관급자재대','현장점검비'].includes(x.name));
 if(separate.length&&grand===contract+separate.reduce((s,x)=>s+x.difference,0))
  notes.push('총공사비 차액 '+won(grand)+' 대조 · 도급액 '+won(contract)+' / '+separate.map(x=>x.name+' '+won(x.difference)).join(' / '));
 if(delta('폐기물처리비')?.difference===contract&&contract===grand)
  notes.push('도급액과 총공사비의 차액이 모두 폐기물처리비 차액 '+won(contract)+'과 일치합니다. 원본 부가세와 적용 범위를 함께 확인하세요.');
 return notes;
}
