/* Raw values always stay in cells. Search, totals and ordering use separate keys. */
const Records = (() => {
  const digits = x => String(x ?? '').replace(/\D/g, '');
  const normal = x => String(x ?? '').trim().toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const pad = n => String(n).padStart(2, '0');
  const dayKey = (year, month, day) => year + '-' + pad(month) + '-' + pad(day);
  const time = day => Date.parse(day + 'T00:00:00Z');
  const isoDay = ms => new Date(ms).toISOString().slice(0,10);
  const monthStart = (y,m,d) => Date.UTC(y,m,Math.min(d,new Date(Date.UTC(y,m+1,0)).getUTCDate()));
  function periodFor(key, startDay) {
    const [y,m,d] = key.split('-').map(Number);
    const month = m - (time(key) >= monthStart(y,m-1,startDay) ? 1 : 2);
    return {from:isoDay(monthStart(y,month,startDay)),to:isoDay(monthStart(y,month+1,startDay)-86400000)};
  }
  // Treat the literal date on an export as its billing day. Never shift to the device time zone.
  function stamp(raw, separateTime='') {
    const date = raw.trim().match(/^(\d{1,4})[./-](\d{1,2})[./-](\d{1,4})(?:[ T]+(.*))?$/);
    if (!date) return {day:'', sort:null};
    let [,a,b,c,rest=''] = date;
    let [y,m,d] = a.length===4 ? [+a,+b,+c] : [+c,+a,+b];
    if(y<100) y+=y<70?2000:1900;
    const day=dayKey(y,m,d);
    if (!Number.isFinite(time(day)) || isoDay(time(day))!==day) return {day:'',sort:null};
    const t=(rest||separateTime).trim().match(/^(\d{1,2}):(\d\d)(?::(\d\d(?:\.\d+)?))?\s*(AM|PM)?/i);
    let clock=0;
    if(t) {
      const h=t[4] ? +t[1]%12+(/pm/i.test(t[4])?12:0) : +t[1];
      clock=((60*h + +t[2])*60 + +(t[3]||0))*1000;
    }
    return {day,sort:time(day)+clock};
  }
  function parseCSV(text) {
    const source=text.replace(/^\uFEFF/,'').replace(/^sep=(.)\r?\n/i,'');
    const delim=text.match(/^sep=(.)\r?\n/i)?.[1] || [',','\t',';'].map(ch => {
      const frequencies=source.split(/\r\n|\n|\r/,40).map(line=>line.split(ch).length-1);
      return [ch,frequencies.filter(n=>n>=2).length*100+frequencies.filter(Boolean).length];
    }).sort((a,b)=>b[1]-a[1])[0][0];
    const rows=[];
    let row=[], field='', quoted=false;
    for(let i=0;i<source.length;i++){
      const ch=source[i];
      if(quoted){
        if(ch!=='"') field+=ch;
        else if(source[i+1]==='"'){field+='"'; i++;}
        else quoted=false;
      } else if(ch==='"' && !field) quoted=true;
      else if(ch===delim){ row.push(field); field=''; }
      else if(ch==='\r'||ch==='\n'){
        if(ch==='\r' && source[i+1]==='\n') i++;
        row.push(field); rows.push(row); row=[]; field='';
      } else field+=ch;
    }
    if(quoted) throw Error('Unclosed quote in the CSV. Check the original file.');
    if(field || row.length) rows.push([...row,field]);
    return rows;
  }
  function decode(bytes){
    if(bytes[0]===255 && bytes[1]===254) return new TextDecoder('utf-16le').decode(bytes);
    if(bytes[0]===254 && bytes[1]===255) return new TextDecoder('utf-16be').decode(bytes);
    try {return new TextDecoder('utf-8',{fatal:true}).decode(bytes);}
    catch {return new TextDecoder('windows-1252').decode(bytes);}
  }
  const patterns={
    date:/^(?:start |usage |event |session |call |message |transaction )?(?:date|datetime|timestamp)\b/,
    time:/^(?:time|start time|call time)$/,
    number:/^(?:(?:mobile |phone |called |calling |other party |to from |from to |contact )?(?:number|no)|phone|to from|from to|msisdn)$/,
    duration:/\bduration\b|^minutes?\b|^mins?\b|^talk time\b/,
    destination:/\bdestination\b|^location$|^city$/,
    direction:/\bdirection\b|^sent received$|^in out$/,
    type:/^(?:(?:message|service|usage|data|record|call|text) )?type$|^message$/,
    service:/^service$/,
    charges:/\b(?:charges?|cost|amount charged)\b/,
    data:/\b(?:kb|mb|gb|tb|b|bytes?|kilobytes?|megabytes?|gigabytes?|data used|data usage|data amount|data volume|volume|total data)\b|^(?:data|usage|used|size|quantity|amount)$/,
    unit:/^units?$/
  };
  function schema(head) {
    const result={}, names=head.map(normal);
    for(const [key,re] of Object.entries(patterns)){
      const i=names.findIndex(v=>re.test(v));
      if(i>=0)result[key]=i;
    }
    // Some carrier data exports label the date column "undefined".
    // Recognize that schema without renaming its original header.
    if(names[0]==='undefined' && names[1]==='usage' && names[2]==='service') result.date=0;
    return result;
  }
  function minutes(v,heading){
    const t=v.trim().replace(/,/g,'');
    if(!t) return null;
    const clock=t.match(/^(\d+):(\d{1,2})(?::(\d{1,2}))?$/);
    if(clock) return clock[3]!==undefined ? +clock[1]*60 + +clock[2] + +clock[3]/60 : +clock[1]+ +clock[2]/60;
    const units=[...t.matchAll(/(\d*\.?\d+)\s*(hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s)\b/gi)];
    if(units.length) return units.reduce((sum,[,n,u])=>sum + +n*({h:60,m:1,s:1/60})[u[0].toLowerCase()],0);
    return Number.isFinite(+t) ? +t * (/seconds?|\bsec\b/i.test(heading)?1/60:1) : null;
  }
  function dataMB(v,heading,unit='') {
    const t=v.trim().replace(/,/g,'');
    const n=t.match(/^\d*\.?\d+/);
    if(!n)return null;
    const u=(t+' '+unit+' '+heading).match(/(?:^|[^a-z])((?:[kmgt]i?b|b|(?:kilo|mega|giga|tera)?bytes?))\b/i)?.[1];
    if(!u)return null;
    const scale={b:1/1048576,k:1/1024,m:1,g:1024,t:1048576}[u[0].toLowerCase()];
    return +n[0]*scale;
  }
  function extract(name, sheet, table, dates=new Map()){
    const at=table.findIndex(row=>{
      const sc=schema(row);
      return sc.date!=null && [sc.duration,sc.number,sc.direction,sc.data,sc.type,sc.destination].some(i=>i!=null);
    });
    if(at<0) throw Error('No usage table found. Include a Date column and call, message or data fields.');
    const pre=table.slice(0,at);
    const meta=re=>pre.find(r=>re.test(normal(r[0])))?.[1]||'';
    const line=digits(meta(/^(usage for|phone number|line|mobile number)$/)) || name.match(/(?:^|\D)(\d{10,15})(?:\D|$)/)?.[1] || '';
    const total=meta(/^(total use|total usage|total)$/);
    const head=table[at].slice();
    const body=table.slice(at+1);
    let width=head.length;
    for(const row of body)width=Math.max(width,row.length);
    while(width>0 && !head[width-1] && body.every(r=>!r[width-1]))width--;
    if(width>256)throw Error('Too many columns. Choose a usage export.');
    const headers=Array.from({length:width},(_,i)=>head[i]??'');
    const sc=schema(headers);
    const hint=normal([sheet,total,name].join(' '));
    let kind;
    if(sc.data!=null && (sc.duration==null || /\bdata\b|\b[mgk]b\b/.test(hint)))kind='data';
    else if(sc.duration!=null)kind='calls';
    else if(sc.direction!=null || sc.type!=null || /messages?|text|sms|mms/.test(hint))kind='messages';
    else if(sc.number!=null)kind='calls';
    else throw Error('The record type is unclear. Check your column headings.');
    const file={name,sheet,headers,sc,line,total,kind,rows:[]};
    let first='',last='';
    body.forEach((r,j)=>{
      if(r.every(x=>!x.trim()))return;
      const cells=headers.map((_,i)=>r[i]??'');
      const get=key=>cells[sc[key]]??'';
      const timestamp=dates.get((at+j+1)+':'+sc.date) || stamp(get('date'),get('time'));
      const day=timestamp.day;
      if(day && (!first||day<first))first=day;
      if(day>last)last=day;
      const amount=kind==='calls'? minutes(get('duration'),headers[sc.duration]||'') :
        kind==='data'? dataMB(get('data'),headers[sc.data]||'',get('unit')) : 1;
      const direction=get('direction') || (kind==='calls' && get('destination') ? (/^incoming$/i.test(get('destination').trim())?'INCOMING':'OUTGOING'):'');
      const row={file,cells,get,day,sort:timestamp.sort,amount,direction,sourceRow:at+j+2,
        search:cells.join(' ').toLowerCase(),phone:digits(get('number'))};
      file.rows.push(row);
    });
    if(!file.rows.length)throw Error('There are no records below the header.');
    // A carrier statement may contain a few sessions dated before the start.
    // Keep complete monthly statements together. Custom dates still use the actual day.
    if(total && last && meta(/^usage for$/)){
      const p=periodFor(last,7);
      const within=file.rows.filter(r=>r.day>=p.from && r.day<=p.to);
      if(within.length>=file.rows.length*0.9 && within.some(r=>r.day===p.from) &&
          file.rows.every(r=>r.day && time(r.day)>=time(p.from)-6*86400000))file.billing=p;
    }
    if(kind==='data' && total)file.reportedMB=dataMB(total,'');
    return Object.assign(file,{first,last});
  }
  function read(name,bytes) {
    if(/\.(?:csv|tsv|txt)$/i.test(name)){
      return {files:[extract(name,'',parseCSV(decode(bytes)))],issues:[]};
    }
    if(!/\.(?:xlsx|xls|xlsm|xlsb)$/i.test(name))throw Error('Choose a CSV or Excel file.');
    const book=XLSX.read(bytes,{type:'array',cellText:true,cellNF:true,cellFormula:false,cellHTML:false});
    const files=[],issues=[];
    for(const sheet of book.SheetNames) {
      const ws=book.Sheets[sheet];
      if(!ws?.['!ref'])continue;
      try {
        const range=XLSX.utils.decode_range(ws['!ref']);
        if(range.e.c>255 || (range.e.r+1)*(range.e.c+1)>4000000)throw Error('Sheet too large. Export the usage table as CSV.');
        range.s={r:0,c:0};
        const dates=new Map();
        const rows=XLSX.utils.sheet_to_json(ws,{header:1,raw:false,defval:'',blankrows:true,range});
        for(const [i,row] of rows.entries()){
          for(let c=0;c<row.length;c++){
            const cell=ws[XLSX.utils.encode_cell({r:i,c})];
            if(cell?.t==='n' && cell.z && XLSX.SSF.is_date(cell.z)) {
              const x=XLSX.SSF.parse_date_code(cell.v,{date1904:!!book.Workbook?.WBProps?.date1904});
              if(x)dates.set(i+':'+c,stamp(dayKey(x.y,x.m,x.d),x.H+':'+pad(x.M)+':'+pad(x.S)));
            }
          }
        }
        files.push(extract(name,sheet,rows,dates));
      } catch(e) { issues.push(sheet+' — '+e.message); }
    }
    if(!files.length)throw Error(issues.join(' ')||'No usage sheets found.');
    return {files,issues};
  }
  function sum(rows) {
    let value=0, missing=0;
    for(const {amount} of rows) {
      if(amount==null)missing++; else value+=amount;
    }
    return {value,missing};
  }
  function same(a,b) {
    return a.line===b.line && a.kind===b.kind && a.rows.length===b.rows.length &&
      a.headers.length===b.headers.length && a.headers.every((v,i)=>v===b.headers[i]) &&
      a.rows.every((row,i)=>row.cells.every((v,j)=>v===b.rows[i].cells[j]));
  }
  function columns(files) {
    const result=new Map();
    for(const file of files) {
      const seen=new Map();
      file.headers.forEach((header,i)=>{
        const count=(seen.get(header)||0)+1;
        seen.set(header,count);
        const id=JSON.stringify([header,count]);
        if(!result.has(id))result.set(id,{id,header,positions:new Map()});
        result.get(id).positions.set(file,i);
      });
    }
    return Array.from(result.values()).map(col=>({
      ...col,read:row=>row.cells[col.positions.get(row.file)]??''
    }));
  }
  function exported(rows){
    const cols=columns(new Set(rows.map(r=>r.file)));
    return [cols.map(c=>c.header),...rows.map(r=>cols.map(c=>c.read(r)))];
  }
  const csv=matrix=>matrix.map(row=>row.map(item=>'"'+String(item).replace(/"/g,'""')+'"').join(',')).join('\r\n')+'\r\n';
  function workbook(tables){
    const book=XLSX.utils.book_new();
    for(const [name,matrix] of tables){
      const sheet=XLSX.utils.aoa_to_sheet(matrix);
      sheet['!cols']=matrix[0].map((h,i)=>({wch:matrix.reduce((n,r)=>Math.max(n,Math.min(String(r[i]??'').length+3,72)),Math.max(13,h.length+5))}));
      sheet['!autofilter']={ref:sheet['!ref']};
      XLSX.utils.book_append_sheet(book,sheet,name);
    }
    return XLSX.write(book,{type:'array',bookType:'xlsx',compression:true});
  }
  return {read,parseCSV,periodFor,stamp,time,isoDay,digits,sum,same,columns,exported,csv,workbook};
})();
if(typeof module!=='undefined')module.exports=Records;
