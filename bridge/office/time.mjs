/** Do not interpret a remote wall clock in the computer's time zone. */
const aliases = new Map([
  ['China Standard Time','Asia/Shanghai'],['Taipei Standard Time','Asia/Taipei'],
  ['Tokyo Standard Time','Asia/Tokyo'],['Singapore Standard Time','Asia/Singapore'],
  ['AUS Eastern Standard Time','Australia/Sydney'],['Eastern Standard Time','America/New_York'],
  ['Pacific Standard Time','America/Los_Angeles'],['GMT Standard Time','Europe/London']
]);
const wallPattern=/^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)(?::(\d\d)(?:\.\d+)?)?$/;
const compact=/^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)(Z?)$/i;
const dated=/^(\d{4})(\d\d)(\d\d)$/;
function validDay(day){
  const stamp=new Date(day+'T00:00:00Z');
  return Number.isFinite(+stamp)&&stamp.toISOString().slice(0,10)===day;
}
function matchingInstants(wall,zone) {
  if(!zone || zone.length>96 || !wallPattern.test(wall))return [];
  const target=Date.parse(wall+'Z');
  if(!Number.isFinite(target))return [];
  const second=wall.slice(0,19).padEnd(19,':00');
  if(new Date(target).toISOString().slice(0,19)!==second)return [];
  let fmt;
  try {
    fmt=new Intl.DateTimeFormat('en-GB',{timeZone:aliases.get(zone)||zone,year:'numeric',month:'2-digit',
      day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
  } catch {return [];}
  const at=ms=>{
    const p=Object.fromEntries(fmt.formatToParts(ms).map(x=>[x.type,x.value]));
    return Date.UTC(+p.year,+p.month-1,+p.day,+p.hour,+p.minute,+p.second);
  };
  // Probe both sides of a clock change, then require an exact wall-time round trip.
  const whole=target-new Date(target).getUTCMilliseconds();
  const offsets=new Set([-36,0,36].map(h=>whole+h*3600000).map(ms=>at(ms)-ms));
  return [...offsets].map(delta=>target-delta).filter(ms=>at(ms)===whole);
}

export function timeValue(when,allDay=false) {
  if(!when)return '';
  const s=when.dateTime || when.date || when;
  if(typeof s!=='string'||s.length>128)return '';
  if(/^\d{4}-\d\d-\d\d(?:T|$)/.test(s)&&!validDay(s.slice(0,10)))return '';
  if(/^\d{4}-\d\d-\d\d$/.test(s))return s;
  if(allDay&&/^\d{4}-\d\d-\d\dT/.test(s))return s.slice(0,10);
  if(wallPattern.test(s)){
    if(when.timeZone==='UTC')return timeValue(s+'Z');
    const instants=matchingInstants(s,when.timeZone);
    return instants.length===1?new Date(instants[0]).toISOString():'';
  }
  // Accept RFC 5322 offsets and explicit ISO offsets. An unspecified time remains unconverted.
  if(!/(?:Z|UTC|GMT|[+-]\d\d:?\d\d)(?: \([^()]*\))?$/i.test(s))return '';
  const date=new Date(s);
  return Number.isNaN(+date)?'':date.toISOString();
}

export function calendarTime(record) {
  const index=record.indexOf(':');
  if(index<0 || record.length>512)return '';
  const attr=record.slice(0,index),raw=record.slice(index+1);
  const end=/^DTEND/i.test(attr),label=end?'结束':'开始';
  if(dated.test(raw)){
    const day=raw.replace(dated,'$1-$2-$3');
    return validDay(day)?label+'日期 '+day+(end?'（全天事件结束日不计入）':'（全天）'):label+'日期无效，请核对原文';
  }
  if(!compact.test(raw))return label+'时间格式无法确认，请核对原文';
  const iso=raw.replace(compact,'$1-$2-$3T$4:$5:$6$7');
  if(!validDay(iso.slice(0,10))||+iso.slice(11,13)>23||+iso.slice(14,16)>59||+iso.slice(17,19)>59)
    return label+'时间无效，请核对原文';
  if(/Z$/i.test(iso))return label+'时间 UTC '+iso;
  const zone=attr.match(/;TZID=(?:"([^"]+)"|([^;]+))/i);
  if(!zone)return label+'时间 '+iso+'（未指定时区，请确认当地时间）';
  const matches=matchingInstants(iso,zone[1]||zone[2]);
  if(matches.length===1)return label+'时间 UTC '+new Date(matches[0]).toISOString();
  return label+(matches.length>1?'时间处于夏令时回拨重复区间，请确认偏移量':'时区未知或当地时间不存在，请核对原文');
}
