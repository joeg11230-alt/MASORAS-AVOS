/* School-calendar display only. All calculations run on the device.
   The Hebrew day rolls over at an estimated Lakewood, NJ sunset, not at midnight.
   This is not a precise zmanim service. No location permission or network request. */
(()=>{
  const TZ='America/New_York',LAT=40.1,LON=-74.2,DAY=86400000;
  const deg=Math.PI/180;
  let civil,hebrew,english;
  function formatters(){
    if(!civil)civil=new Intl.DateTimeFormat('en-US-u-ca-gregory-nu-latn',{timeZone:TZ,year:'numeric',month:'numeric',day:'numeric'});
    if(!hebrew)hebrew=new Intl.DateTimeFormat('he-IL-u-ca-hebrew-nu-latn',{timeZone:'UTC',year:'numeric',month:'long',day:'numeric'});
    if(!english)english=new Intl.DateTimeFormat('en-US-u-ca-hebrew-nu-latn',{timeZone:'UTC',year:'numeric',month:'long',day:'numeric'});
    if(hebrew.resolvedOptions().calendar!=='hebrew'||english.resolvedOptions().calendar!=='hebrew')throw Error('Hebrew calendar unavailable');
  }
  const parts=(f,d)=>Object.fromEntries(f.formatToParts(d).filter(p=>p.type!=='literal').map(p=>[p.type,p.value]));
  function hebrewNumber(n){
    if(!Number.isInteger(n)||n<1||n>999)return String(n);
    let text='';
    const letters=[[400,'ת'],[300,'ש'],[200,'ר'],[100,'ק'],[90,'צ'],[80,'פ'],[70,'ע'],[60,'ס'],[50,'נ'],[40,'מ'],[30,'ל'],[20,'כ'],[10,'י'],[9,'ט'],[8,'ח'],[7,'ז'],[6,'ו'],[5,'ה'],[4,'ד'],[3,'ג'],[2,'ב'],[1,'א']];
    for(const [value,letter] of letters){
      while(n>=value){
        if(n===15){text+='טו';n=0;break;}
        if(n===16){text+='טז';n=0;break;}
        text+=letter;n-=value;
      }
      // 15 and 16 use conventional Hebrew date lettering even within a year.
      if(n===15||n===16){text+=n===15?'טו':'טז';n=0;break;}
    }
    return text.length===1?text+'׳':text.slice(0,-1)+'״'+text.slice(-1);
  }
  function sunsetUtc(year,month,day){
    const midnight=Date.UTC(year,month-1,day);
    const ordinal=(midnight-Date.UTC(year,0,1))/DAY+1;
    const days=(Date.UTC(year+1,0,1)-Date.UTC(year,0,1))/DAY;
    // Solar declination and equation of time approximation, with UTC minutes
    // measured from the civil date's midnight (summer sunset may be >1440).
    const g=2*Math.PI/days*(ordinal-1+.25);
    const eq=229.18*(.000075+.001868*Math.cos(g)-.032077*Math.sin(g)-.014615*Math.cos(2*g)-.040849*Math.sin(2*g));
    const decl=.006918-.399912*Math.cos(g)+.070257*Math.sin(g)-.006758*Math.cos(2*g)+.000907*Math.sin(2*g)-.002697*Math.cos(3*g)+.00148*Math.sin(3*g);
    const cosHour=(Math.cos(90.833*deg)-Math.sin(LAT*deg)*Math.sin(decl))/(Math.cos(LAT*deg)*Math.cos(decl));
    const hour=Math.acos(Math.min(1,Math.max(-1,cosHour)))/deg;
    return midnight+(720-4*LON-eq+4*hour)*60000;
  }
  function format(instant=new Date()){
    try{
      formatters();
      const p=parts(civil,instant),y=Number(p.year),m=Number(p.month),d=Number(p.day);
      const roll=instant.getTime()>=sunsetUtc(y,m,d);
      const date=new Date(Date.UTC(y,m-1,d+(roll?1:0),12));
      const h=parts(hebrew,date),en=parts(english,date),year=Number(h.year),day=Number(h.day);
      if(!year||!day||!h.month)return null;
      const millennia=Math.floor(year/1000),rest=year%1000;
      const yearText=(millennia?hebrewNumber(millennia):'')+(rest?hebrewNumber(rest):'');
      return {text:hebrewNumber(day)+' ב'+h.month+' '+yearText,
        english:en.day+' '+en.month+' '+en.year,year,day,month:h.month};
    }catch{return null;}
  }
  window.maJewishDate={format,sunsetUtc};
})();
