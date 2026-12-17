const assert=require('node:assert/strict');
global.XLSX=require('../vendor/xlsx.full.min.js');
const R=require('../src/records.js');
const rows=[['Date (Pacific)','Number','Destination','Direction','Type','Charges'],
  ['2026-10-03T04:01:58.000Z','000123','City, NY','INCOMING','TEXT',''],
  ['2026-10-03T04:01:58.000Z','000123','City, NY','INCOMING','TEXT',''],
  ['10/2/2026 16:20','00123','"Quoted"','OUTGOING','PIC','0.21']];
const parsed=R.read('messages.csv',Buffer.from('\uFEFF'+R.csv(rows))).files[0];
assert.deepEqual(R.exported(parsed.rows),rows);
assert.deepEqual(R.parseCSV('"One\nTwo","""",\r\n'),[['One\nTwo','"','']]);
assert.equal(parsed.rows[0].day,'2026-10-03');
assert.equal(parsed.rows.at(-1).day,'2026-10-02');
assert.deepEqual(R.periodFor('2026-12-07',7),{from:'2026-12-07',to:'2027-01-06'});
assert.deepEqual(R.periodFor('2024-02-29',31),{from:'2024-02-29',to:'2024-03-30'});
assert.deepEqual(R.periodFor('2024-02-28',31),{from:'2024-01-31',to:'2024-02-28'});
const data='Date,Data Usage,Charges\r\n12/7/2026,2 GB,\r\n12/8/2026,1024 KB,\r\n12/8/2026,50 MB,\r\n12/8/2026,15,\r\n';
const df=R.read('data.csv',Buffer.from(data)).files[0];
assert.deepEqual(R.sum(df.rows),{value:2099,missing:1});
for(const type of ['xls','xlsx']){
  const wb=XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet(rows),'Messages');
  const bytes=new Uint8Array(XLSX.write(wb,{bookType:type,type:'array'}));
  const x=R.read('usage.'+type,bytes).files[0];
  assert.deepEqual(R.exported(x.rows),rows);
  assert.equal(R.same(x,parsed),true);
}
console.log('Passed CSV, XLS, XLSX, duplicate row, period boundary, missing unit and data volume checks.');
