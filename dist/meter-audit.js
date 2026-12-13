import {resolveCostScopes} from './cost-scopes.js';

const key=v=>String(v??'').normalize('NFKC').toLowerCase().replace(/[\s\u200b-\u200d\ufeff]/g,'');
const meterName=/^(?:수도계량기|계량기|수도미터)$/;
const workName=/^(?:수도계량기|계량기|수도미터)(?:보호통|보호함)?(?:설치|교체|부설|철거|이설)$/;
export const meterWork=line=>workName.test(key(line.name));
function size(line){
 const spec=key(line.spec).replace(/[φø∅]/g,'d');
 const m=spec.match(/^(?:d|s)?(\d+)(?:mm|su|a)?$/);
 if(!m)return null;
 const n=Number(m[1]);
 return [13,15,16].includes(n)?15:n;
}
function product(line){
 const n=key(line.name);
 if(meterName.test(n)&&size(line))return 'meter:'+size(line);
 if(!/^(?:수도)?계량기보호(?:통|함)$/.test(n))return null;
 const m=key(line.spec).replace(/[φø∅]/g,'d').match(/^((?:d|s)?\d+(?:mm|su|a)?)(?:[x×*]h?(\d+)(?:mm)?)?$/);
 return m?'box:'+size({spec:m[1]})+':'+(m[2]||800):null;
}
export function meterAudit(project){
 const active=resolveCostScopes(project.lines).filter(l=>!l.level&&!l.exclude&&!l.deduction&&l.qty>0);
 const supplied=active.filter(l=>l.bucket==='government');
 const products=new Set(supplied.map(product).filter(Boolean));
 const meters=supplied.filter(l=>meterName.test(key(l.name)));
 const sizes=new Set(meters.map(size));
 const issues=new Map();
 for(const l of active){
  if(l.bucket==='government'&&meterWork(l)){
   issues.set(l.id,'관급자재에 설치·교체 작업이 있습니다. 관급 계량기와 보호통의 자재 행을 확인하세요.');
  }
  if(l.bucket!=='direct')continue;
  if(products.has(product(l)))issues.set(l.id,'동일 규격이 직접공사비와 관급자재에 모두 있습니다. 별도 구매 여부를 확인하세요.');
  if(/^((수도)?계량기|수도미터)설치$/.test(key(l.name))&&size(l)&&sizes.size&&!sizes.has(null)&&!sizes.has(size(l))){
   issues.set(l.id,'설치 구경과 관급 계량기 구경('+[...sizes].map(n=>'D'+n).join(', ')+')이 다릅니다. 설치품과 자재를 확인하세요.');
  }
 }
 return issues;
}
export function blockedSupplyLink(line,rate,issues){
 if(issues.has(line.id))return issues.get(line.id);
 if(line.bucket==='direct'&&rate?.government)return '직접공사비에 관급 단가가 선택됐습니다. 계상 구분을 확인하세요.';
 if(line.bucket==='government'&&rate&&meterWork(rate))return '관급자재에 설치품을 연결할 수 없습니다. 실제 자재를 확인하세요.';
 return '';
}
