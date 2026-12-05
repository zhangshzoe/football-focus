export const isPurchaseDate=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;
export function normalizePurchaseTime(value,precision){
  if(precision==='date'){
    if(!isPurchaseDate(value))throw new Error('购买日期无效');
    return {purchasedAt:value,purchasedAtPrecision:'date'};
  }
  if(precision!==undefined&&precision!=='datetime')throw new Error('购买时间精度无效');
  if(typeof value!=='string'||/^\d{4}-\d{2}-\d{2}$/.test(value)||!Number.isFinite(Date.parse(value)))throw new Error('购买时间无效');
  return {purchasedAt:new Date(value).toISOString(),...(precision?{purchasedAtPrecision:'datetime'}:{})};
}
export function purchaseTimeLabel(record){
  if(record.purchasedAtPrecision==='date'&&isPurchaseDate(record.purchasedAt))return `${record.purchasedAt}（仅记录日期，时分未知）`;
  return Number.isFinite(Date.parse(record.purchasedAt))?new Date(record.purchasedAt).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false}):'未记录';
}
// Compare Beijing calendar days consistently. Date-only records have no ordering
// within that day, so they follow timed records without assigning a fake time.
export function purchaseTimeSortKey(record){
  if(record.purchasedAtPrecision==='date')return record.purchasedAt;
  return new Date(Date.parse(record.purchasedAt)+8*3600000).toISOString();
}
