// Per-phone observations, not an account, quota or billing estimate.
const nonnegative=x=>Number.isSafeInteger(x)&&x>=0
export function trackedUsage(u){
  if(!u||typeof u!=='object')return null
  const input=u.inputTokens??u.input_tokens,output=u.outputTokens??u.output_tokens
  const total=u.totalTokens??u.total_tokens??(nonnegative(input)&&nonnegative(output)?input+output:null)
  if(!nonnegative(total))return null
  return {totalTokens:total,inputTokens:nonnegative(input)?input:0,outputTokens:nonnegative(output)?output:0}
}
const blank=()=>({tasks:0,totalTokens:0,inputTokens:0,outputTokens:0,measured:0})
export function usage(store,owner,date=new Date()){
  const startDay=new Date(date.getFullYear(),date.getMonth(),date.getDate())
  const startWeek=new Date(startDay)
  startWeek.setDate(startWeek.getDate()-(startWeek.getDay()+6)%7)
  const today=blank(),week=blank(),day=startDay.toISOString()
  let largest=0
  const rows=store.db.prepare(`SELECT json_extract(data,'$.usage') AS measured,
      coalesce(json_extract(data,'$.finishedAt'),json_extract(data,'$.createdAt')) AS at
      FROM records WHERE kind='task' AND owner=? AND updated>=?
      AND json_extract(data,'$.restoredFrom') IS NULL`).iterate(owner,startWeek.toISOString())
  for(const row of rows){
    if(!row.at||row.at<startWeek.toISOString()||row.at>date.toISOString())continue
    const measured=row.measured&&trackedUsage(JSON.parse(row.measured))
    for(const group of row.at>=day?[today,week]:[week]){
      group.tasks++
      if(measured){
        group.measured++
        for(const k of ['totalTokens','inputTokens','outputTokens'])group[k]+=measured[k]
      }
    }
    if(measured&&row.at>=day)largest=Math.max(largest,measured.totalTokens)
  }
  return {today,week,largest,from:day,weekFrom:startWeek.toISOString()}
}
