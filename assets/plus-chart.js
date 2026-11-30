// Only illustrative constants exist in the public bundle. Live values arrive after server authorization.
export const previewChart={buckets:[{min:20,max:29,count:8},{min:30,max:39,count:14},{min:40,max:49,count:6},{min:50,max:100,count:3}],total:31,medianDiscount:34};
export function distributionChart(data,ko=false){
 const t=(a,b)=>ko?a:b,buckets=data.buckets||[],max=Math.max(1,...buckets.map(b=>Number(b.count)||0));
 return `<div class="plus-distribution"><div class="plus-distribution-plot">${buckets.map(b=>{
  const count=Math.max(0,Number(b.count)||0),min=Number(b.min)||0,maxValue=Number(b.max)||0;
  return `<div class="plus-chart-column"><strong>${count}<span>${t('개',' listings')}</span></strong><div class="plus-chart-track"><i style="height:${Math.max(2,count/max*100)}%"></i></div><span>${min===50?'50%+':`${min}–${maxValue}%`}</span></div>`;
 }).join('')}</div><div class="plus-chart-insight"><span>${t('할인율 중앙값','Median discount')}</span><strong>${data.medianDiscount===null?'—':`−${Number(data.medianDiscount)||0}<small>%</small>`}</strong><p>${t('지금 올라온 급매의 가격 차이를<br>한눈에 살펴보세요.','See how far today’s deals sit<br>below their reference prices.')}</p><small>${Number(data.total)||0}${t('개 매물 기준',' listings in this view')}</small></div></div>`;
}
