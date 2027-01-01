const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const window={};vm.runInNewContext(fs.readFileSync(require('node:path').join(__dirname,'../jewish-date.js'),'utf8'),{window,Intl,Date,Math});
const {format,sunsetUtc}=window.maJewishDate;
const value=s=>format(new Date(s));
test('Hebrew date and full year use traditional letter notation',()=>{
  assert.equal(value('2027-01-01T16:00:00Z').text,'כ״ב בטבת ה׳תשפ״ז');
  assert.equal(value('2027-01-01T16:00:00Z').year,5787);
});
test('Hebrew calendar year changes on Tishrei 1',()=>{
  assert.equal(value('2026-09-11T15:00:00Z').year,5786);
  assert.equal(value('2026-09-12T15:00:00Z').year,5787);
  assert.equal(value('2026-09-12T15:00:00Z').day,1);
});
test('sunset rollover uses Lakewood time independently of device timezone',()=>{
  const sunset=sunsetUtc(2027,1,1);
  assert.ok(sunset>Date.parse('2027-01-01T21:25Z')&&sunset<Date.parse('2027-01-01T22:05Z'));
  assert.equal(format(new Date(sunset-1)).day,22);
  assert.equal(format(new Date(sunset+1)).day,23);
  assert.equal(value('2027-01-02T05:01:00Z').day,23);
});
test('summer sunsets after UTC midnight and DST work without double rollover',()=>{
  const sunset=sunsetUtc(2027,7,1);
  assert.ok(sunset>Date.parse('2027-07-02T00:10Z')&&sunset<Date.parse('2027-07-02T01:10Z'));
  assert.equal(format(new Date(sunset-1)).day,26);
  assert.equal(format(new Date(sunset+1)).day,27);
  assert.equal(value('2027-07-02T04:01:00Z').day,27);
});
test('leap years distinguish Adar I and Adar II and traditional fifteen/sixteen',()=>{
  assert.equal(value('2024-02-24T16:00Z').text,'ט״ו באדר א׳ ה׳תשפ״ד');
  assert.equal(value('2024-02-25T16:00Z').text,'ט״ז באדר א׳ ה׳תשפ״ד');
  assert.equal(value('2024-03-24T16:00Z').month,'אדר ב׳');
});
