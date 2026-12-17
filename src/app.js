'use strict';
const $=id=>document.getElementById(id);
const icon=(name,cls='')=>'<svg aria-hidden="true" class="icon '+cls+'"><use href="#'+name+'"/></svg>';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const external=(label,url)=>'<a target="_blank" rel="noopener noreferrer" href="'+url+'">'+label+'</a>';
const pretty=(n,decimals=3)=>n.toLocaleString('en-US',{maximumFractionDigits:decimals});
const count=(n,unit)=>pretty(n)+' '+unit+(n===1?'':'s');
const phone=n=>n.replace(/^1?(\d{3})(\d{3})(\d{4})$/,'($1) $2-$3');
const titles={calls:'Calls',messages:'Messages',data:'Data',summary:'Usage overview'};
const tabs=['data','calls','messages'];
const pageSize=8;
const modal=$('modal');
const labelDate=d=>new Date(d+'T00:00:00Z').toLocaleDateString('en-US',{month:'short',day:'2-digit',year:'numeric',timeZone:'UTC'});
const spanLabel=({from,to})=>from===to?labelDate(from):labelDate(from)+' - '+labelDate(to);
const fileName=f=>f.name+(f.sheet?' · '+f.sheet:'');
const lineLabel=n=>n?phone(n):'Unspecified line';
const state={files:[],line:'',names:{},cycles:{},tab:'calls',period:null,search:'',filters:{},page:1,sort:'date',asc:false,raw:false};
let listed=[],columns=[],selection=[],available=[],noticeTimer,importing=false;
const today=()=>{
  const now=new Date();
  return Records.isoDay(Date.UTC(now.getFullYear(),now.getMonth(),now.getDate()));
};
function notify(message) {
  clearTimeout(noticeTimer);
  $('toast').textContent=message;
  $('toast').hidden=false;
  noticeTimer=setTimeout(()=>$('toast').hidden=true,4000);
}
function dialog(title,contents,small=false) {
  modal.className=small?'compact':'';
  modal.innerHTML='<div class="dialog-top"><h2 id="dialog-title">'+esc(title)+'</h2><button type="button" data-do="close" aria-label="Close">'+icon('close')+'</button></div>'+contents;
  if(!modal.open)modal.showModal();
  modal.scrollTop=0;
}
function resetView(){
  Object.assign(state,{page:1,sort:'date',asc:false,raw:false,search:'',filters:{}});
}
const lineFiles=()=>state.files.filter(f=>f.line===state.line);
const lineRows=()=>lineFiles().flatMap(f=>f.rows);
const cycle=()=>state.cycles[state.line]||7;
const statementDay=r=>cycle()===7 && r.file.billing ? r.file.billing.from : r.day;
function periods(){
  const seen=new Map();
  for(const row of lineRows()) {
    const date=statementDay(row);
    if(!date)continue;
    const p=Records.periodFor(date,cycle());
    if(!seen.has(p.from))seen.set(p.from,{...p,count:0});
    seen.get(p.from).count++;
  }
  return Array.from(seen.values()).sort((a,b)=>b.from.localeCompare(a.from));
}
function usageName(){
  return state.names[state.line]||(state.line?'My line':'My usage');
}
function selectLine(line,preferred){
  state.line=line;
  const files=lineFiles();
  if(line && line===state.files[0]?.line && state.names[line]===undefined){
    state.names[line]=loadedName;
  }
  const set=periods();
  state.tab=preferred || (files.some(f=>f.kind==='calls')?'calls':files[0]?.kind||'calls');
  state.period=set.length && !files.some(f=>f.rows.some(r=>!r.day))?set[0]:null;
  resetView();
}
function selectPeriod(p) {
  state.period=p;
  resetView();
  modal.close();
  render();
}
function showTab(tab){
  modal.close();
  state.tab=tab;
  resetView();
  render();
}
function inPeriod(row,p=state.period) {
  if(!p)return true;
  const day=p.custom?row.day:statementDay(row);
  return day && day>=p.from && day<=p.to;
}
function periodInfo() {
  const p=state.period;
  if(!p)return state.files.length?count(lineFiles().length,'file')+' imported':'Import your usage records';
  if(p.custom)return 'Custom date range';
  const days=(Records.time(p.to)-Records.time(today()))/86400000;
  if(days<0)return 'Past billing period';
  if(today()<p.from)return 'Upcoming billing period';
  return days===0?'Last day of billing period':count(days,'day')+' left in billing period';
}
function renderContext(){
  const name=usageName();
  const summary=state.tab==='summary';
  $('profile-name').textContent=state.names[state.line] || (state.line?'My line':'My files');
  document.title=titles[state.tab]+' · '+name;
  const subtitle=[summary && state.names[state.line],state.line && phone(state.line)].filter(Boolean).join(' · ');
  $('context').innerHTML='<nav class="crumbs" aria-label="Breadcrumb"><button data-do="account">My account</button><span>/</span>'+
    (summary?'<strong>Usage overview</strong>':'<button data-do="summary" title="View usage summary">Usage overview</button><span>/</span><strong aria-current="page">'+esc(name)+'</strong>')+'</nav>'+
    '<div class="identity"><h1>'+esc(summary?'Usage overview':name)+'</h1>'+
    (subtitle?'<div>'+esc(subtitle)+'</div>':'')+'</div>'+
    '<div class="period"><div><h2>'+esc(state.period?spanLabel(state.period):'All records')+'</h2><div>'+periodInfo()+'</div></div>'+
    '<button class="period-link" data-do="period"><span>Pick a billing period</span>'+icon('calendar')+'</button></div>'+
    '<nav class="tabs" aria-label="Usage history">'+tabs.map(k=>'<button data-do="'+k+'" '+(state.tab===k?'aria-current="page"':'')+'>'+titles[k]+'</button>').join('')+'</nav>';
}
function dataLabel(v) {
  if(v>0 && v<1/1024)return pretty(v*1048576)+' B';
  if(v>0 && v<1)return pretty(v*1024)+' KB';
  return v>=1024?pretty(v/1024,4)+' GB':pretty(v,5)+' MB';
}
function totalLabel(kind,rows) {
  const {value,missing}=Records.sum(rows);
  if(!rows.length && kind==='data')return 'No data records';
  if(missing && missing===rows.length)return count(rows.length,'record');
  if(kind==='messages')return count(value,'message');
  if(kind==='data'){
    const byFile=new Map();
    for(const row of rows)byFile.set(row.file,(byFile.get(row.file)||0)+1);
    if([...byFile].every(([file,n])=>file.reportedMB!=null && n===file.rows.length)){
      if(byFile.size===1)return esc(rows[0].file.total).replace(/(\d)([A-Za-z])/, '$1 $2');
      const mb=[...byFile.keys()].reduce((sum,f)=>sum+f.reportedMB,0);
      return dataLabel(mb);
    }
  }
  return (kind==='data'?dataLabel(value):count(value,'minute'))+(missing?'*':'');
}
function renderStats(rows,kind) {
  const sum=Records.sum(rows);
  const title=kind==='summary'?count(rows.length,'record'):totalLabel(kind,rows);
  const sub={calls:'Total call duration',data:'Total data usage',messages:'Total messages',summary:'Total usage records'}[kind];
  const warning=sum.missing && kind!=='summary'?' · '+pretty(sum.missing)+' without a readable '+(kind==='data'?'unit':'duration'):'';
  $('stats').innerHTML='<div class="narrow stats-inner"><div><div class="big">'+title+'</div><div>'+sub+warning+'</div></div>'+
    '<button data-do="download" '+(!rows.length?'disabled':'')+'>'+icon('download')+'Download '+count(rows.length,'record')+'</button></div>';
}
function summaryDetail(k,rows){
  if(!rows.length)return lineFiles().some(f=>f.kind===k)?'No records this period':'No file imported';
  if(k==='messages'){
    const totals=new Map();
    for(const row of rows){
      const type=row.get('type')||'Unspecified';
      totals.set(type,(totals.get(type)||0)+1);
    }
    return [...totals].map(([name,n])=>pretty(n)+' '+esc(name)).join(' · ');
  }
  return count(rows.length,k==='calls'?'call':'record');
}
const summaryGroups=rows=>['calls','messages','data'].map(k=>[k,rows.filter(r=>r.file.kind===k)]);
function renderSummary(){
  renderStats(selection,'summary');
  $('content').innerHTML='<div class="summary-view"><h2>Usage summary</h2>'+
    summaryGroups(selection).map(([k,rows])=>'<button class="summary-item" data-do="'+k+'"><span><strong>'+titles[k]+'</strong><small>'+
      summaryDetail(k,rows)+
      '</small></span><b>'+(rows.length?totalLabel(k,rows):'—')+'</b>'+icon('arrow','right')+'</button>').join('')+
    '<div class="summary-tools"><button class="link" data-do="period">Change billing period</button><button class="link" data-do="upload">'+icon('upload')+'Manage files</button></div>'+
    (selection.some(r=>r.amount==null)?'<p>* Totals omit records with unreadable durations or data units.</p>':'')+
    '<h2>Billing history</h2><div class="history">'+periods().map(p=>'<button data-period="'+p.from+'"><span>'+spanLabel(p)+'</span>'+count(p.count,'record')+icon('arrow','right')+'</button>').join('')+
    '<button data-period="all"><span>All records</span>'+count(lineRows().length,'record')+icon('arrow','right')+'</button></div></div>';
}
function render(){
  renderContext();
  selection=lineRows().filter(r=>inPeriod(r));
  if(!state.files.length){
    renderStats([],state.tab);
    $('content').innerHTML='<div class="welcome"><h2>Upload usage records</h2><p>Select one or more T-Mobile call, message or data exports. Your files stay on this device.</p>'+dropZone()+'<p class="muted">Independent file viewer · No sign-in required</p></div>';
    return;
  }
  if(state.tab==='summary'){renderSummary();return;}
  available=selection.filter(r=>r.file.kind===state.tab);
  $('content').innerHTML='<div class="search-box">'+icon('search')+'<input id="query" type="search" autocomplete="off" placeholder="'+(state.tab==='data'?'Search data usage':'Search phone number')+'" aria-label="Search records" value="'+esc(state.search)+'">'+
    '<button data-do="filters" class="filter-button" aria-label="Filters and display" title="Filters and display">'+icon('filter')+'</button></div>'+
    '<div id="match-count" role="status"></div><div id="table"></div><div id="pager"></div>';
  $('query').addEventListener('input',e=>{state.search=e.target.value;state.page=1;renderRows();});
  renderRows();
}
const collator=new Intl.Collator('en-US',{numeric:true,sensitivity:'base'});
function makeColumns(){
  const files=new Set(available.map(r=>r.file));
  if(state.raw){
    return Records.columns(files).map((c,i)=>({key:c.id,label:c.header||'Column '+(i+1),get:c.read,
      order:r=>{const j=c.positions.get(r.file);return j==null?'':j===r.file.sc.date?r.sort:j===r.file.sc.duration||j===r.file.sc.data?r.amount:c.read(r);}}));
  }
  const fields=state.tab==='calls'?['date','number','destination','duration','direction','type','charges']:
    state.tab==='messages'?['date','number','destination','direction','type','charges']:['date','time','data','unit','service','type','destination','charges'];
  return fields.filter(k=>available.some(r=>r.get(k).trim()!=='')).map(k=>({
    key:k,label:k==='data'?available.find(r=>r.get('data'))?.file.headers[available.find(r=>r.get('data')).file.sc.data]||'Data':
      k[0].toUpperCase()+k.slice(1),get:r=>r.get(k),
    order:r=>k==='date'?r.sort:k==='duration'||k==='data'?r.amount:k==='number'?r.phone||r.get(k):r.get(k)
  }));
}
function matches(r,q,num) {
  const f=state.filters;
  if(q && !r.search.includes(q) && (!num || !r.phone.includes(num)))return false;
  if(f.from && (!r.day||r.day<f.from) || f.to && (!r.day||r.day>f.to))return false;
  if(f.direction && r.direction!==f.direction)return false;
  if(f.type && r.get('type')!==f.type)return false;
  if(f.destination && r.get('destination')!==f.destination)return false;
  if(f.source && fileName(r.file)!==f.source)return false;
  if(f.min && (r.amount==null||r.amount<+f.min) || f.max && (r.amount==null||r.amount>+f.max))return false;
  return true;
}
function renderRows(){
  const q=state.search.toLowerCase().trim();
  const num=/^[\d()\s+.-]+$/.test(q)?Records.digits(q):'';
  listed=available.filter(r=>matches(r,q,num));
  columns=makeColumns();
  const order=columns.find(c=>c.key===state.sort)?.order || (r=>r.sort);
  listed.sort((a,b)=>{
    const x=order(a),y=order(b);
    if(x==null||y==null)return (x==null)-(y==null);
    return (state.asc?1:-1)*(typeof x==='number'&&typeof y==='number'?x-y:collator.compare(String(x),String(y)));
  });
  const active=Object.keys(state.filters).length;
  document.querySelector('.filter-button').classList.toggle('active',!!active||state.raw);
  $('match-count').innerHTML='showing '+pretty(listed.length)+' of '+count(available.length,'record')+
    (active||q?'<button data-do="clear" class="link">Clear'+(active?' filters':' search')+'</button>':'')+
    (state.raw?'<button data-do="compact" class="link">Compact view</button>':'');
  renderStats(listed,state.tab);
  if(!listed.length){
    const noun={calls:'call',data:'data usage',messages:'message'}[state.tab];
    $('table').innerHTML='<div class="empty"><h2>'+(available.length?'No matching records':'No '+noun+' records')+'</h2>'+
    (available.length?'<button data-do="clear" class="link">Clear search and filters</button>':
      '<p>'+(lineFiles().some(f=>f.kind===state.tab)?'Choose another billing period or upload a file.':'Upload a '+noun+' export to see usage for this line.')+'</p>'+
      '<button class="solid" data-do="upload">'+icon('upload')+'Upload files</button>')+'</div>';
    $('pager').innerHTML='';
    return;
  }
  renderTable();
}
function dateCell(raw,row){
  const clock=raw.match(/[T ](\d{1,2}):(\d\d)(?::\d\d(?:\.\d+)?)?Z?$/);
  if(clock && row.day){
    const [year,month,day]=row.day.split('-');
    const [,hour,minute]=clock;
    return '<time title="'+esc(raw)+'">'+month+'/'+day+'/'+year.slice(-2)+
      '<small>'+(Number(hour)%12||12)+':'+minute+(+hour>=12?' PM':' AM')+'</small></time>';
  }
  const parts=raw.match(/^(\d{1,4}[./-]\d\d?[./-]\d{1,4})([ T].*)$/);
  return parts?esc(parts[1])+'<small>'+esc(parts[2])+'</small>':esc(raw);
}
function renderTable(){
  const pages=Math.max(1,Math.ceil(listed.length/pageSize));
  state.page=Math.min(Math.max(1,state.page),pages);
  const start=(state.page-1)*pageSize;
  const simple=!state.raw && state.tab==='calls' && columns.map(c=>c.key).join() === 'date,number,destination,duration';
  const paired=['date,number,destination,direction,type','date,number,destination,duration,charges'].includes(columns.map(c=>c.key).join());
  const variant=simple?'calls-table':state.raw?'source-table':'flexible '+state.tab+'-extra'+(paired?' paired':'');
  const activeColumn=Math.max(0,columns.findIndex(c=>c.key===state.sort));
  const headers=columns.map((c,j)=>{
    const active=activeColumn===j;
    const sorted=active?(state.asc?'ascending':'descending'):'none';
    return '<th scope="col" aria-sort="'+sorted+'"><button data-sort="'+j+'">'+esc(c.label)+icon('arrow',active && state.asc?'up':'')+'</button></th>';
  }).join('');
  const rows=listed.slice(start,start+pageSize).map((r,i)=>{
    return '<tr data-row="'+(start+i)+'" title="View original record">'+columns.map((c,j)=>{
      const value=c.get(r);
      const content=c.key==='date'?dateCell(value,r):esc(value);
      return '<td class="field-'+(state.raw?'raw':c.key)+'" data-label="'+esc(c.label)+'">'+
        (j===0?'<button aria-label="View record '+(start+i+1)+'" data-row="'+(start+i)+'">'+(content||'View')+'</button>':content)+'</td>';
    }).join('')+'</tr>';
  }).join('');
  $('table').innerHTML='<div class="table-scroll '+variant+'"><table aria-label="'+titles[state.tab]+' history"><thead><tr>'+headers+'</tr></thead><tbody>'+rows+'</tbody></table></div>';
  $('pager').innerHTML='<nav aria-label="Pagination"><button class="round" aria-label="Previous page" data-page="'+(state.page-1)+'" '+(state.page===1?'disabled':'')+'>'+icon('arrow','left')+'</button><label>page <input id="page-number" inputmode="numeric" aria-label="Page number" value="'+state.page+'"></label>of '+pretty(pages)+'<button class="round" aria-label="Next page" data-page="'+(state.page+1)+'" '+(state.page===pages?'disabled':'')+'>'+icon('arrow','right')+'</button></nav>';
  const input=$('page-number');
  input.addEventListener('focus',()=>input.select());
  input.addEventListener('keydown',e=>{
    if(e.key==='Enter')input.blur();
    if(e.key==='Escape'){input.value=state.page;input.blur();}
  });
  input.addEventListener('change',()=>{
    const value=Number(input.value);
    if(!Number.isInteger(value)||value<1||value>pages){input.value=state.page;notify('Enter a page from 1 to '+pages+'.');return;}
    if(value!==state.page)goPage(value);
  });
}
function goPage(value){
  state.page=value;renderTable();
  const y=$('match-count').getBoundingClientRect().top;
  if(y<0) $('match-count').scrollIntoView({block:'start'});
}
function details(i){
  const r=listed[i];
  dialog('Original record','<dl class="fields">'+r.file.headers.map((h,j)=>'<div><dt>'+esc(h||'Column '+(j+1))+'</dt><dd>'+esc(r.cells[j])+'</dd></div>').join('')+
    '</dl><p class="muted source">'+esc(fileName(r.file))+' · Row '+r.sourceRow+'</p><div class="actions"><button class="plain" data-do="close">Close</button></div>');
}
function periodDialog(){
  const [latest,...older]=periods();
  const years=new Map();
  for(const p of older){
    const year=p.to.slice(0,4);
    if(!years.has(year))years.set(year,[]);
    years.get(year).push(p);
  }
  function choice(from,label){
    const active=(state.period?.from||'all')===from && !state.period?.custom;
    return '<button class="cycle-option" data-period="'+from+'" aria-pressed="'+active+'">'+
      '<span class="cycle-mark">'+(active?icon('check'):'')+'</span>'+esc(label)+'</button>';
  }
  const short=d=>labelDate(d).split(',')[0];
  const groups=[...years].map(([year,options])=>
    '<details class="cycle-year" open><summary>'+icon('chevron')+'Periods ending in '+year+'</summary>'+
    options.map(p=>choice(p.from,short(p.from)+' - '+short(p.to))).join('')+'</details>').join('');
  dialog('Pick a billing period','<div class="cycle-menu">'+
    (latest?choice(latest.from,spanLabel(latest)):'')+groups+
    '<div class="cycle-more">'+choice('all','All records')+'</div></div>'+
    '<form id="dates"><h3>Custom dates</h3><div class="pair">'+dateInput('From','from',state.period?.from,true)+dateInput('To','to',state.period?.to,true)+'</div>'+
    '<p role="alert" class="error"></p><div class="actions"><button type="button" data-do="account" class="link">Billing settings</button><button class="solid">Apply dates</button></div></form>');
  modal.classList.add('period-dialog');
  modal.scrollTop=0;
  $('dates').onsubmit=e=>{
    e.preventDefault();
    const data=Object.fromEntries(new FormData(e.target));
    if(data.from>data.to){e.target.querySelector('.error').textContent='End date must follow the start date.';return;}
    selectPeriod({...data,custom:true});
  };
}
function dateInput(label,key,value,required=false){
  return '<label>'+label+'<input name="'+key+'" type="date" value="'+esc(value||'')+'" '+(required?'required':'')+'></label>';
}
function selectInput(label,key,values){
  const opts=[...new Set(values.filter(Boolean))].sort(collator.compare);
  if(!opts.length)return '';
  return '<label>'+label+'<select name="'+key+'"><option value="">All</option>'+opts.map(v=>'<option value="'+esc(v)+'" '+(state.filters[key]===v?'selected':'')+'>'+esc(v)+'</option>').join('')+'</select></label>';
}
function filters(){
  const f=state.filters;
  const amt=state.tab==='data'?'MB':'minutes';
  dialog('Filters and display','<form id="filters"><div class="pair">'+dateInput('From','from',f.from)+dateInput('To','to',f.to)+'</div>'+
    selectInput('Direction','direction',available.map(r=>r.direction))+
    selectInput('Type','type',available.map(r=>r.get('type')))+
    selectInput('Destination','destination',available.map(r=>r.get('destination')))+
    (state.tab==='messages'?'':'<div class="pair"><label>Min. '+amt+'<input type="number" step="any" min="0" name="min" value="'+esc(f.min)+'"></label><label>Max. '+amt+'<input type="number" step="any" min="0" name="max" value="'+esc(f.max)+'"></label></div>')+
    selectInput('Source file','source',available.map(r=>fileName(r.file)))+
    '<label class="check"><input type="checkbox" name="raw" '+(state.raw?'checked':'')+'>Show all original columns</label>'+
    '<p class="muted">Select any row to see the complete record and source file.</p>'+
    '<p role="alert" class="error"></p><div class="actions"><button type="button" data-do="reset-filters" class="link">Reset filters</button><button class="solid">Apply filters</button></div></form>');
  $('filters').onsubmit=e=>{
    e.preventDefault();
    const data=Object.fromEntries([...new FormData(e.target)].filter(([,v])=>v!==''));
    const warn=e.target.querySelector('.error');
    if(data.from && data.to && data.from>data.to){warn.textContent='End date must follow the start date.';return;}
    if(data.min && data.max && +data.min>+data.max){warn.textContent='Maximum must be at least the minimum.';return;}
    const raw=!!data.raw; delete data.raw;
    if(state.raw!==raw)Object.assign(state,{sort:'date',asc:false});
    Object.assign(state,{filters:data,page:1,raw});
    modal.close();renderRows();
  };
}
function account(){
  const lines=[...new Set(state.files.map(f=>f.line))];
  dialog('My account','<div class="choices">'+
    menuItem('summary','Usage overview','See totals for calls, messages and data')+
    menuItem('upload','Upload and manage files',count(state.files.length,'file')+' in this viewer')+
    '</div>'+(state.files.length?
    '<form id="settings"><h3>Line settings</h3>'+(lines.length>1?'<label>Line<select id="line">'+lines.map((l,i)=>'<option value="'+i+'" '+(l===state.line?'selected':'')+'>'+esc(lineLabel(l))+'</option>').join('')+'</select></label>':'<p>'+esc(lineLabel(state.line))+'</p>')+
    '<label>Display name<input name="name" value="'+esc(state.names[state.line])+'" maxlength="36" placeholder="Optional"></label>'+
    '<label>First day of the billing period<select name="day">'+Array.from({length:31},(_,i)=>'<option '+(cycle()===i+1?'selected':'')+'>'+(i+1)+'</option>').join('')+'</select></label>'+
    '<div class="actions"><button type="button" data-do="close" class="link">Cancel</button><button class="solid">Save changes</button></div></form>':''));
  if($('line'))$('line').onchange=e=>{selectLine(lines[+e.target.value]);modal.close();render();};
  if($('settings'))$('settings').onsubmit=e=>{
    e.preventDefault();
    const settings=Object.fromEntries(new FormData(e.target));
    state.names[state.line]=settings.name.trim();
    if(+settings.day!==cycle()){
      state.cycles[state.line]=+settings.day;
      selectLine(state.line,state.tab);
    }
    modal.close();render();
  };
}
function dropZone(){
  return '<button data-do="browse" class="drop-zone">'+icon('upload')+'<strong>Choose files</strong><span>or drop CSV or Excel files here</span></button>';
}
function upload(messages=[]){
  dialog('Upload files','<p>Choose one or more call, message or data exports. Files are read on this device and kept only in this tab.</p>'+dropZone()+
    '<div id="import-status" role="status">'+messages.map(m=>'<p>'+esc(m)+'</p>').join('')+'</div>'+
    (state.files.length?'<div class="file-head"><h3>Loaded files ('+state.files.length+')</h3><button class="link" data-do="remove-all">Clear all</button></div>'+
    '<div class="files">'+state.files.map((f,i)=>'<div>'+icon('file')+'<span>'+esc(fileName(f))+'<small>'+titles[f.kind]+' · '+count(f.rows.length,'record')+' · '+esc(lineLabel(f.line))+'</small></span><button type="button" data-remove="'+i+'" aria-label="Remove '+esc(fileName(f))+'">'+icon('close')+'</button></div>').join('')+'</div>':'')+
    '<div class="actions"><button class="link" data-do="help">File help</button><button class="solid" data-do="close">Done</button></div>');
}
async function importFiles(fileList) {
  if(importing || !fileList.length)return;
  importing=true;
  const issues=[],newFiles=[];
  if(!modal.open||!$('import-status'))upload();
  $('import-status').textContent='Reading files…';
  try{
    for(const item of fileList){
      try{
        if(item.size>50*1024*1024)throw Error('Please split this file into parts under 50 MB.');
        const result=Records.read(item.name,new Uint8Array(await item.arrayBuffer()));
        for(const file of result.files){
          if(!file.line && [...new Set(state.files.map(f=>f.line))].length===1) file.line=state.line;
          if([...state.files,...newFiles].some(f=>Records.same(f,file)))issues.push(fileName(file)+' is already loaded.');
          else newFiles.push(file);
        }
        issues.push(...result.issues.map(msg=>item.name+' — '+msg));
      }catch(err){issues.push(item.name+' — '+err.message);}
    }
    if(newFiles.length){
      state.files.push(...newFiles);
      const initial=newFiles.find(f=>f.kind==='calls')||newFiles[0];
      selectLine(initial.line,initial.kind);
      const latest=newFiles.filter(f=>f.line===state.line && f.kind===initial.kind).map(f=>f.last).sort().at(-1);
      if(latest && state.period)state.period=Records.periodFor(latest,cycle());
      render();
    }
    const message='Loaded '+count(newFiles.length,'table')+' · '+count(newFiles.reduce((s,f)=>s+f.rows.length,0),'record');
    if(issues.length)upload([...(newFiles.length?[message]:[]),...issues]);
    else{modal.close();notify(message);}
  }finally{importing=false;}
}
function menuItem(action,label,detail='') {
  return '<button data-do="'+action+'"><span>'+label+(detail?'<small>'+detail+'</small>':'')+'</span>'+icon('arrow','right')+'</button>';
}
function navigation(){
  dialog('Menu','<div class="choices">'+menuItem('summary','Usage overview')+menuItem('upload','Upload files')+menuItem('period','Pick a billing period')+
    menuItem('account','Account')+menuItem('help','Contact &amp; support')+menuItem('shop','Shop')+external('Benefits','https://www.t-mobile.com/benefits')+'</div>',true);
}
function help(){
  dialog('Contact & support','<h3>About this viewer</h3><p>This independent viewer opens your downloaded T-Mobile usage files locally. It has no connection to a live account. Files and settings added here last until you close or reload the page.</p>'+
    '<h3>Importing records</h3><p>Use a CSV, XLS or XLSX export with a date column and the original usage headers. Select multiple files together. Repeated records are kept. Identical tables are skipped.</p>'+
    '<p>For mobile data, include a unit in the amount, column header or Unit field. Totals use 1,024 MB per GB. Dates follow each source file without a time zone conversion.</p>'+
    '<h3>Reading the table</h3><p>Choose a heading to sort. Select a row to inspect the original record. Use the filter icon in the search box to show all original columns. You can change the billing start day under Account.</p>'+
    '<div class="choices">'+menuItem('upload','Upload files')+external('T-Mobile support ↗','https://www.t-mobile.com/support')+external('Contact T-Mobile ↗','https://www.t-mobile.com/contact-us')+'</div>');
}
function downloadDialog(){
  const summary=state.tab==='summary';
  const rows=summary?selection:listed;
  if(!rows.length)return;
  const risky=!summary && rows.some(r=>[...r.cells,...r.file.headers].some(v=>/^[\s]*[=@+\-]/.test(v)&&!/^[-\d()+ .]+$/.test(v)));
  dialog('Download records','<p>'+(summary?'Export totals for the selected period.':'All '+count(rows.length,'matching record')+' across every page will include the original columns and values.')+'</p>'+
    '<div class="choices"><button data-save="xlsx"><span>Excel (.xlsx)<small>'+(summary?'Summary and each usage table':'Original values preserved as text')+'</small></span>'+icon('download')+'</button>'+
    '<button data-save="csv"><span>CSV (.csv)<small>'+(summary?'Summary totals only':'Comma-separated, UTF-8')+'</small></span>'+icon('download')+'</button></div>'+
    (risky?'<p class="error">Some cells could be read as formulas when you open a CSV in a spreadsheet. Use Excel (.xlsx) to keep them as text.</p>':''),true);
}
function save(format) {
  const summary=state.tab==='summary';
  const rows=summary?selection:listed;
  const label=state.period?state.period.from+'_'+state.period.to:'all';
  let tables;
  if(summary){
    const groups=summaryGroups(rows);
    const matrix=[['Line','Period','Usage','Records','Total','Rows without amount']];
    for(const [k,group] of groups)matrix.push([state.line,state.period?spanLabel(state.period):'All records',titles[k],group.length,group.length?totalLabel(k,group):'',Records.sum(group).missing]);
    tables=[['Summary',matrix],...groups.filter(([,group])=>group.length).map(([k,group])=>[titles[k],Records.exported(group)])];
  } else tables=[[titles[state.tab],Records.exported(rows)]];
  const excel=format==='xlsx';
  const blob=new Blob([excel?Records.workbook(tables):'\uFEFF'+Records.csv(tables[0][1])],{type:excel?'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':'text/csv;charset=utf-8'});
  const url=URL.createObjectURL(blob);
  const link=document.createElement('a');
  link.href=url;
  link.download='Usage_'+state.tab+'_'+label+'.'+format;
  document.body.append(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
  modal.close();
}
function removeFiles(index){
  if(index===undefined){state.files=[];state.names={};state.cycles={};}
  else state.files.splice(index,1);
  selectLine(state.files.some(f=>f.line===state.line)?state.line:state.files[0]?.line||'');
  render();upload();
}
const actions={
  calls:()=>showTab('calls'), messages:()=>showTab('messages'), data:()=>showTab('data'),summary:()=>showTab('summary'),
  account,navigation,help,upload:()=>upload(),period:periodDialog,filters,download:downloadDialog,
  search:()=>{
    if(state.tab==='summary')showTab('calls');
    if(!$('query')){upload();return;}
    $('query').focus();$('query').select();
  },
  billing:()=>dialog('Bill & pay','<p>Review your imported usage here. For billing or payments, visit T-Mobile.</p><div class="choices">'+menuItem('period','Pick a billing period')+menuItem('summary','Usage summary')+external('T-Mobile billing support ↗','https://www.t-mobile.com/support/account/pay-your-bill')+'</div>',true),
  shop:()=>dialog('Shop at T-Mobile','<div class="choices">'+external('Phones ↗','https://www.t-mobile.com/cell-phones')+external('Plans ↗','https://www.t-mobile.com/cell-phone-plans')+external('Accessories ↗','https://www.t-mobile.com/accessories')+'</div>',true),
  close:()=>modal.close(),browse:()=>$('file-picker').click(),
  'remove-all':()=>dialog('Clear all files?','<p>This removes files from the current view only. Your original files stay on your device.'+(loadedExports.length?' Reloading this private copy restores the embedded exports.':'')+'</p><div class="actions"><button class="link" data-do="upload">Cancel</button><button class="solid" data-do="confirm-clear">Clear files</button></div>',true),
  'confirm-clear':()=>removeFiles(),
  clear:()=>{Object.assign(state,{page:1,search:'',filters:{}});render();},
  'reset-filters':()=>{resetView();modal.close();render();},
  compact:()=>{Object.assign(state,{page:1,raw:false,sort:'date',asc:false});renderRows();},
  license:()=>dialog('Licenses','<h3>SheetJS Community Edition</h3><pre>'+esc($('license').content.textContent)+'</pre>')
};
document.addEventListener('click',e=>{
  const el=e.target.closest('[data-do],[data-period],[data-sort],[data-page],[data-row],[data-remove],[data-save]');
  if(!el||el.disabled)return;
  const d=el.dataset;
  if(d.do)actions[d.do]?.();
  else if(d.period)selectPeriod(d.period==='all'?null:periods().find(p=>p.from===d.period));
  else if(d.sort!=null){
    const key=columns[+d.sort].key;
    state.asc=key===state.sort?!state.asc:true;
    state.sort=key;state.page=1;renderRows();
  }
  else if(d.page)goPage(+d.page);
  else if(d.row!=null)details(+d.row);
  else if(d.remove!=null)removeFiles(+d.remove);
  else if(d.save)save(d.save);
});
modal.addEventListener('click',e=>{
  if(e.target===modal){
    const rect=modal.getBoundingClientRect();
    if(e.clientX<rect.left||e.clientX>rect.right||e.clientY<rect.top||e.clientY>rect.bottom)modal.close();
  }
});
$('file-picker').addEventListener('change',e=>{
  const files=Array.from(e.target.files);e.target.value='';importFiles(files);
});
document.addEventListener('dragover',e=>{
  if(!e.dataTransfer.types.includes('Files'))return;
  e.preventDefault();e.dataTransfer.dropEffect='copy';
  document.querySelectorAll('.drop-zone').forEach(el=>el.classList.add('dragging'));
});
for(const type of ['dragleave','drop'])document.addEventListener(type,e=>{
  document.querySelectorAll('.drop-zone').forEach(el=>el.classList.remove('dragging'));
  if(type==='drop'&&e.dataTransfer.files.length){e.preventDefault();importFiles(Array.from(e.dataTransfer.files));}
});
document.querySelectorAll('.social').forEach(el=>{
  el.innerHTML=[['instagram','Instagram','https://www.instagram.com/tmobile/'],['facebook','Facebook','https://www.facebook.com/TMobile/'],['x-social','X','https://x.com/TMobile'],['youtube','YouTube','https://www.youtube.com/user/TMobile']].map(([id,label,url])=>external('<span class="sr-only">'+label+'</span>'+icon(id),url)).join('');
});
for(const [name,base64] of loadedExports){
  const bytes=Uint8Array.from(atob(base64),v=>v.charCodeAt(0));
  state.files.push(...Records.read(name,bytes).files);
}
if(state.files.length){
  const initial=state.files[0].line;
  state.names[initial]=loadedName;
  state.cycles[initial]=7;
  selectLine(initial);
}
render();
