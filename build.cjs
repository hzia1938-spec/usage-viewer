const fs=require('node:fs');
const path=require('node:path');
const read=f=>fs.readFileSync(path.join(__dirname,f),'utf8');
const html=read('src/page.html');
const shared={
  STYLE:read('src/styles.css'),
  // Escape literal control characters in code page strings for HTML file detection.
  LIBRARY:read('vendor/xlsx.full.min.js').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/g,
    ch=>'\\x'+ch.charCodeAt(0).toString(16).padStart(2,'0')),
  LICENSE:read('vendor/SheetJS-LICENSE.txt').replaceAll('&','&amp;').replaceAll('<','&lt;'),
  MODEL:read('src/records.js'),
  APP:read('src/app.js')
};
function build(out,files){
  const parts={...shared,NAME:JSON.stringify(process.env.USAGE_NAME??'Andre').replaceAll('<','\\u003c'),INPUT:JSON.stringify(files).replaceAll('<','\\u003c')};
  fs.writeFileSync(out,html.replace(/\/\*([A-Z]+)\*\//g,(_,key)=>parts[key]),{mode:0o600});
  fs.chmodSync(out,files.length?0o600:0o644);
  console.log('Built',path.basename(out),files.length?'(private, '+files.length+' files)':'(empty)');
}
build(path.join(__dirname,'index.html'),[]);
if(process.argv[2]==='--private'){
  const [, , ,dest,...paths]=process.argv;
  if(!dest || !paths.length || !dest.endsWith('.html'))throw Error('Provide an output HTML path and CSV files.');
  if(path.resolve(dest)===path.join(__dirname,'index.html'))throw Error('Choose a separate destination.');
  build(dest,paths.map(f=>[path.basename(f),fs.readFileSync(f).toString('base64')]));
}
