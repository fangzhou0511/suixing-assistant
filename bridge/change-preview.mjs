// Show the first differing region in bounded space, including very long one-line files.
export function previewEdit(name,oldText,newText){
  if(oldText===newText)return name+' · 未变化'
  const a=oldText.split(/\r?\n/),b=newText.split(/\r?\n/)
  let start=0,endA=a.length,endB=b.length
  while(start<endA&&start<endB&&a[start]===b[start])start++
  if(start===endA&&start===endB)return name+' · 仅换行符变化'
  while(endA>start&&endB>start&&a[endA-1]===b[endB-1]){endA--;endB--}
  let column=0
  if(start<endA&&start<endB){
    const max=Math.min(a[start].length,b[start].length)
    while(column<max&&a[start][column]===b[start][column])column++
  }
  const rows=[name+' · 第 '+(start+1)+' 行起，原 '+(endA-start)+' 行 → 新 '+(endB-start)+' 行']
  function append(prefix,lines,end){
    for(let n=start;n<Math.min(start+4,end);n++){
      const from=n===start?Math.max(column-40,0):0
      const cleaned=lines[n].slice(from,from+120).replace(/[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,'�')
      rows.push(prefix+' '+(from?'…':'')+cleaned+(lines[n].length>from+120?'…':''))
    }
    if(end-start>4)rows.push('… 省略 '+(end-start-4)+' 行')
  }
  append('−',a,endA);append('+',b,endB)
  return rows.join('\n')
}
