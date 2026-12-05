import {options,baseCost,passName} from './ledger-draft.js';

// Keep each blocking condition attached to the field that can correct it.
export function basketballSaveIssues({legs,date,time,multiple,amount,mode,scan,prefix}){
 const issues=[],add=(label,field)=>issues.push({label,target:prefix+'-'+field});
 const validDay=/^\d{4}-\d{2}-\d{2}$/.test(date)&&Number.isFinite(Date.parse(date))&&new Date(date).toISOString().slice(0,10)===date;
 if(!validDay)add('竞彩销售日期：填写有效日期','date');
 if(!time||!Number.isFinite(Date.parse(time+'+08:00')))add('购买时间：填写有效的北京时间','time');
 if(!Number.isSafeInteger(Number(multiple))||Number(multiple)<1||Number(multiple)>1000000)add('投注倍数：填写 1 至 1000000 的整数','multiple');
 if(!amount||!Number.isFinite(Number(amount))||Number(amount)<=0)add('票面金额：填写大于零的金额','amount');
 if(multiple&&amount!==''&&baseCost(legs)*Number(multiple)!==Number(amount))add('票面金额与注数、倍数不一致：核对金额和倍数','amount');
 if(mode==='screenshot'&&scan&&(scan.unsupportedPass||scan.passType!==passName(legs.length)))add('票面过关方式与当前场次不一致：核对识别原文并重新解析','scan-text');
 legs.forEach((leg,n)=>{
  const name=`第${n+1}场${leg.matchNum?.trim()?'（'+leg.matchNum.trim()+'）':''}`,field=(key)=>`leg-${n}-${key}`;
  for(const [key,label] of [['matchNum','竞彩编号'],['away','客队'],['home','主队']])if(!leg[key]?.trim())add(name+'：补齐'+label,field(key));
  if(!options[leg.marketKey])add(name+'：选择玩法',field('market'));
  if(['hdc','hilo'].includes(leg.marketKey)&&(!Number.isFinite(Number(leg.line))||Math.abs(Number(leg.line)%1)!==.5||leg.marketKey==='hilo'&&Number(leg.line)<=0))add(name+'：核对票面半分盘口',field('line'));
  if(!leg.options.length)add(name+'：添加投注选项',field('options'));
  leg.options.forEach((option,k)=>{
   if(!options[leg.marketKey]?.[option.code])add(`${name}第${k+1}项：选择投注结果`,field(`option-${k}`));
   if(!Number.isFinite(Number(option.odd))||Number(option.odd)<=1||Number(option.odd)>100000)add(`${name}第${k+1}项：填写大于 1 且不超过 100000 的成交 SP`,field(`odd-${k}`));
   if(leg.options.some((other,i)=>i<k&&other.code===option.code))add(`${name}第${k+1}项：修改或移除重复投注选项`,field(`option-${k}`));
  });
  if(legs.some((other,i)=>i<n&&other.matchNum?.trim()===leg.matchNum?.trim()))add(name+'：同一张票不能重复比赛，请核对竞彩编号',field('matchNum'));
 });
 return issues;
}
