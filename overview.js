const $=id=>document.getElementById(id);
function el(tag,text,cls){let e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e}

async function unzip(buffer){
 let b=new Uint8Array(buffer),v=new DataView(buffer),end=-1;
 for(let i=b.length-22;i>=Math.max(0,b.length-65557);i--)if(v.getUint32(i,true)===0x06054b50){end=i;break}
 if(end<0)throw Error('無法讀取 Excel 壓縮格式');
 let pos=v.getUint32(end+16,true),n=v.getUint16(end+10,true),files=new Map(),dec=new TextDecoder();
 for(let k=0;k<n;k++){
  if(v.getUint32(pos,true)!==0x02014b50)throw Error('Excel 目錄格式錯誤');
  let method=v.getUint16(pos+10,true),size=v.getUint32(pos+20,true),nl=v.getUint16(pos+28,true),ex=v.getUint16(pos+30,true),co=v.getUint16(pos+32,true),off=v.getUint32(pos+42,true);
  let name=dec.decode(b.slice(pos+46,pos+46+nl));files.set(name,{method,size,off});pos+=46+nl+ex+co
 }
 return async name=>{
  let f=files.get(name);if(!f)return '';
  let start=f.off+30+v.getUint16(f.off+26,true)+v.getUint16(f.off+28,true),bytes=b.slice(start,start+f.size);
  if(f.method===0)return dec.decode(bytes);
  if(f.method!==8)throw Error('不支援此壓縮方式');
  let stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return await new Response(stream).text()
 }
}
function xml(s){let d=new DOMParser().parseFromString(s,'application/xml');if(d.querySelector('parsererror'))throw Error('Excel XML 格式錯誤');return d}
function tags(n,t){return [...n.getElementsByTagNameNS('*',t)]}

async function readOverview(buffer){
 let read=await unzip(buffer),wbText=await read('xl/workbook.xml'),relText=await read('xl/_rels/workbook.xml.rels');
 if(!wbText||!relText)throw Error('找不到 Excel 工作簿');
 let sheets=tags(xml(wbText),'sheet'),rels=new Map(tags(xml(relText),'Relationship').map(r=>[r.getAttribute('Id'),r.getAttribute('Target')]));
 let ssText=await read('xl/sharedStrings.xml'),ss=ssText?tags(xml(ssText),'si').map(s=>tags(s,'t').map(t=>t.textContent).join('')):[];
 let records=[];
 for(let sh of sheets){
  let id=sh.getAttribute('r:id')||sh.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships','id');
  let target=rels.get(id);if(!target)continue;
  let path=new URL(target,'https://local.invalid/xl/workbook.xml').pathname.slice(1),text=await read(path);if(!text)continue;
  let sheetName=sh.getAttribute('name')||'',rows=new Map();
  for(let row of tags(xml(text),'row')){
   let rn=Number(row.getAttribute('r')),cells=[];
   for(let c of tags(row,'c')){
    let letters=(c.getAttribute('r')||'').match(/^[A-Z]+/)?.[0]||'',col=0;
    for(let ch of letters)col=col*26+ch.charCodeAt(0)-64;
    if(!col)continue;
    let type=c.getAttribute('t'),v=tags(c,'v')[0]?.textContent??'';
    if(type==='s')v=ss[Number(v)]??'';else if(type==='inlineStr')v=tags(c,'t').map(t=>t.textContent).join('');
    cells[col-1]=v
   }
   rows.set(rn,cells)
  }
  // New exports include a complete detail list even when card columns are hidden.
  let summaryFound=false;
  for(let [rn,cells] of rows){
   if(cells[0]!=='盤點存位'||cells[1]!=='客戶'||cells[2]!=='出貨單號'||cells[6]!=='料號')continue;
   summaryFound=true;
   for(let r=rn+1;rows.has(r);r++){
    let v=rows.get(r);if(!v[6])continue;
    records.push({sheet:sheetName,location:v[0]??'',customer:v[1]??'',shipment:v[2]??'',order:v[4]??'',pallet:v[5]??'',material:v[6],box:v[7]??'',qty:v[9]??''})
   }
   break
  }
  if(summaryFound)continue;
  for(let [rn,cells] of rows){
   for(let col of [0,6,12,18]){
    if(!['箱號開始','箱號'].includes(String(cells[col]||'').trim())||!['物料','料號'].includes(String(cells[col+1]||'').trim()))continue;
    let shipment=rows.get(rn-1)?.[col]||sheetName.match(/\((\d{6,})\)/)?.[1]||'';
    let customer=rows.get(rn-2)?.[col]||'',location=rows.get(rn-3)?.[col]||'';
    for(let r=rn+1;rows.has(r);r++){
     let v=rows.get(r)||[],material=String(v[col+1]??'').trim();if(!material||['物料','料號'].includes(material))break;
     records.push({sheet:sheetName,location,customer,shipment,order:v[col+3]??'',material,box:v[col]??'',qty:v[col+2]??'',pallet:v[col+4]??''})
    }
   }
  }
 }
 if(!records.length)throw Error('找不到盤點欄位。請使用「寫入盤點資料_完成(總覽).xlsx」格式。');
 return records
}

let overviewRecords=[],overviewName='',resultLimit=200;
function showOverview(){
 let query=$('overviewQuery').value.normalize('NFKC').trim().toLowerCase();
 let matches=overviewRecords.filter(r=>!query||[r.shipment,r.order,r.material].some(v=>String(v).normalize('NFKC').toLowerCase().includes(query)));
 let body=$('resultRows');body.replaceChildren();
 for(let r of matches.slice(0,resultLimit)){
  let tr=el('tr');for(let key of ['sheet','location','customer','shipment','order','material','box','qty','pallet'])tr.append(el('td',r[key]??''));body.append(tr)
 }
 $('overviewStatus').textContent=overviewName+'　共 '+overviewRecords.length+' 筆明細，符合 '+matches.length+' 筆'+(matches.length>resultLimit?'，目前顯示 '+resultLimit+' 筆':'');
 $('resultTable').hidden=matches.length===0;$('moreResults').hidden=matches.length<=resultLimit
}
$('overviewFile').onchange=async e=>{
 let f=e.target.files[0];if(!f)return;
 $('overviewError').textContent='';$('overviewStatus').textContent='正在讀取總覽…';
 $('overviewQuery').disabled=true;$('clearQuery').disabled=true;$('resultTable').hidden=true;$('moreResults').hidden=true;
 try{
  overviewRecords=await readOverview(await f.arrayBuffer());overviewName=f.name;resultLimit=200;
  $('overviewQuery').value='';$('overviewQuery').disabled=false;$('clearQuery').disabled=false;showOverview()
 }catch(err){
  overviewRecords=[];overviewName='';$('resultRows').replaceChildren();
  $('overviewStatus').textContent='尚未載入總覽';$('overviewError').textContent='讀取失敗：'+err.message
 }
};
$('overviewQuery').oninput=()=>{resultLimit=200;showOverview()};
$('clearQuery').onclick=()=>{$('overviewQuery').value='';resultLimit=200;showOverview();$('overviewQuery').focus()};
$('moreResults').onclick=()=>{resultLimit+=200;showOverview()};
