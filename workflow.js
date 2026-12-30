// Manual inventory entry, source reconciliation and local drafts.
let workSheets=[],activeSheet=0,initializingWorkflow=false,previewLimit=200,approvedSignature='';
const blankDetail=()=>({pallet:'',material:'',box:'',qty:'',order:'',po:'',boxes:'',pieces:''});
const blankCard=()=>({location:'',customer:'',shipment:'',pallet:'',rows:Array.from({length:5},blankDetail)});
const blankGrid=()=>Array.from({length:100},blankCard);
const cloneWork=v=>JSON.parse(JSON.stringify(v));
const sourceKey=r=>JSON.stringify([r.sourceIndex,norm(r.pallet),norm(r.material)]);
const emptyBox=v=>!String(v??'').trim()||/^0+$/.test(String(v).trim());
const filledDetail=r=>['pallet','material','order','qty','box','boxes','pieces','po'].some(k=>String(r[k]??'').trim()!=='');
function blankOnly(r){return !filledDetail(r)}
function saveActive(){
 if(!workSheets[activeSheet])return;
 Object.assign(workSheets[activeSheet],{name:$('sheetName').value||'盤點 '+(activeSheet+1),
  cards:cloneWork(cards),sourceRows:cloneWork(sourceRows),expandedRows:cloneWork(expandedRows),
  sourceName,fatal,issues:cloneWork(issues),customer:defaultCustomer});
}
function activateSheet(i){
 if(i<0||i>=workSheets.length)return;
 activeSheet=i;let s=workSheets[i];
 cards=cloneWork(s.cards);sourceRows=cloneWork(s.sourceRows);expandedRows=cloneWork(s.expandedRows);
 sourceName=s.sourceName;fatal=s.fatal;issues=cloneWork(s.issues);defaultCustomer=s.customer||'';
 $('sheetName').value=s.name;$('customerInput').value=defaultCustomer;
 $('shipmentInput').value='';
 previewLimit=200;updateSheetControls();renderInteractive();
}
function updateSheetControls(){
 let select=$('sheetSelect');select.replaceChildren();
 workSheets.forEach((s,i)=>{let o=el('option',s.name);o.value=String(i);select.append(o)});
 select.value=String(activeSheet);
 for(let id of ['addStorage','saveDraft','newSheet','sheetSelect','sheetName','applyShipment'])$(id).disabled=!workSheets.length;
}
function reconcileSheet(sheet,used){
 let matches=[],errors=[];
 for(let [ci,g] of sheet.cards.entries())for(let [ri,r] of g.rows.entries()){
  if(!filledDetail(r))continue;
  let candidates=sheet.expandedRows.filter(x=>
   norm(x.material)===norm(r.material)&&norm(x.pallet)===norm(r.pallet)&&
   norm(x.order)===norm(r.order)&&String(r.qty??'').trim()!==''&&
   Number(x.qty)===Number(r.qty)&&
   (!g.shipment||g.mixedShipment||norm(g.shipment)===norm(x.shipment))&&
   (!r.inventoryShipment||norm(r.inventoryShipment)===norm(x.shipment))&&
   (emptyBox(r.box)||norm(r.box)===norm(x.box))&&
   (String(r.boxes??'').trim()===''||Number(r.boxes)===Number(x.boxes))&&
   (String(r.pieces??'').trim()===''||Number(r.pieces)===Number(x.pieces))&&
   (!r.po||norm(r.po)===norm(x.po)));
  let hit=candidates.find(x=>!used.has(sheet.sourceId+'|'+sourceKey(x)));
  if(!hit){errors.push('第 '+(ci+1)+' 格第 '+(ri+1)+' 列'+(candidates.length?'重複輸入':'與來源不符'));continue}
  used.add(sheet.sourceId+'|'+sourceKey(hit));matches.push({hit,card:ci,row:ri});
 }
 return {matches,errors}
}
function checkWorkflow(){
 if(!workSheets.length)return {ok:false,errors:[],missing:0,used:new Set()};
 saveActive();
 let used=new Set(),errors=[],expected=new Set(),matches=[];
 for(let [i,s] of workSheets.entries()){
  if(s.fatal)errors.push(s.name+' 的來源資料有錯誤');
  let result=reconcileSheet(s,used);errors.push(...result.errors.map(e=>s.name+' '+e));
  if(i===activeSheet)matches=result.matches;
  for(let r of s.expandedRows)expected.add(s.sourceId+'|'+sourceKey(r));
 }
 let missing=[...expected].filter(k=>!used.has(k)).length;
 return {ok:!errors.length&&!missing&&used.size>0,errors,missing,used,matches};
}
function drawSourcePreview(check){
 let panel=$('sourcePanel');panel.hidden=!workSheets.length;
 if(!workSheets.length)return;
 let s=workSheets[activeSheet],table=$('sourcePreview');table.replaceChildren();
 let fields=[['shipment','出貨單號'],['po','客戶採購單號'],['order','訂單號碼'],['pallet','棧板號碼'],
  ['material','料號'],['box','箱號'],['boxes','箱數'],['qty','出貨數量'],['pieces','支數']];
 let head=el('tr');for(let [,label] of fields)head.append(el('th',label));table.append(head);
 let rows=s.expandedRows;
 for(let r of rows.slice(0,previewLimit)){
  let tr=el('tr'),done=check.used.has(s.sourceId+'|'+sourceKey(r));
  for(let [key] of fields)tr.append(el('td',r[key]??'',done?'verifiedCell':''));
  table.append(tr)
 }
 $('sourceMore').hidden=rows.length<=previewLimit;
}
function refreshWorkflow(){
 if(initializingWorkflow)return;
 let check=checkWorkflow(),status=$('validationStatus');
 status.textContent=!workSheets.length?'載入出貨檔後即可核對資料。':
  check.ok?'核對完成，可以下載。':
  '尚有 '+check.missing+' 筆來源資料未完成核對。'+(check.errors.length?' '+check.errors.slice(0,8).join('；'):'');
 let signature=workflowSignature();
 if(approvedSignature!==signature)approvedSignature='';
 $('approveData').disabled=!check.ok||Boolean(approvedSignature);
 $('download').disabled=!check.ok||!approvedSignature;
 if(check.ok)status.textContent=approvedSignature?'已確認資料核對無誤，可以下載。':'資料符合來源，請按「資料核對無誤」確認後下載。';
 drawSourcePreview(check);
}
function workflowSignature(){
 saveActive();
 return JSON.stringify(workSheets.map(s=>[s.name,s.sourceId,s.cards,s.fatal]))
}
function revokeApproval(){
 approvedSignature='';$('download').disabled=true;
}
$('approveData').onclick=()=>{
 let check=checkWorkflow();if(!check.ok){refreshWorkflow();return}
 approvedSignature=workflowSignature();refreshWorkflow()
};
const originalRenderWorkflow=renderInteractive;
renderInteractive=function(){originalRenderWorkflow();refreshWorkflow()};
const originalApplyWorkflow=applyDirect;
applyDirect=function(g,j,k,value){
 let r=g.rows[j];if(!r)return false;
 if(k==='box'&&emptyBox(value)){r.box=String(value??'').trim();return false}
 if(['pallet','material','box'].includes(k)){
  let hit=matchDirect(g,j,k,value);
  if(hit){
   let group=k==='pallet'?expandedRows.filter(x=>norm(x.pallet)===norm(hit.pallet)&&norm(x.shipment)===norm(hit.shipment)):[hit];
   let additions=group.filter(x=>!g.rows.some((y,n)=>n!==j&&y.sourceIndex!==undefined&&sourceKey(y)===sourceKey(x)));
   let same=r.sourceIndex!==undefined&&sourceKey(r)===sourceKey(hit);
   if(same&&k==='pallet')return true;
   if(!additions.length)return true;
   let replace=blankOnly(r)||k!=='pallet';
   let at=replace?j:j+1;
   if(!g.shipment)g.shipment=hit.shipment;
   else if(norm(g.shipment)!==norm(hit.shipment)){
    for(let row of g.rows)row.inventoryShipment??=g.shipment;
    g.mixedShipment=true;g.shipment='多筆出貨單號';
   }
   g.rows.splice(at,replace?1:0,...additions.map(x=>({...x,inventoryShipment:x.shipment})));
   g._focusRow=at;return true
  }
 }
 return originalApplyWorkflow(g,j,k,value)
};
let sourceSequence=0;
$('file').onchange=async e=>{
 let f=e.target.files[0];if(!f)return;
 try{
  let x=await loadSource(await f.arrayBuffer());saveActive();initializingWorkflow=true;
  sourceRows=x.rows;sourceName=f.name;buildInteractive();
  let s={name:'盤點 '+(workSheets.length+1),sourceId:'source-'+Date.now()+'-'+(++sourceSequence),
   sourceRows:cloneWork(sourceRows),expandedRows:cloneWork(expandedRows),sourceName,
   cards:blankGrid(),fatal,issues:cloneWork(issues),customer:''};
  workSheets.push(s);initializingWorkflow=false;activateSheet(workSheets.length-1);
  $('draftStatus').textContent='已載入文件，請在空白儲格輸入棧板或料號。';
 }catch(err){initializingWorkflow=false;$('warnings').textContent='載入失敗：'+err.message}
};
$('addStorage').onclick=()=>{cards.push(blankCard());renderInteractive()};
$('applyShipment').onclick=()=>{
 let shipment=$('shipmentInput').value.trim();if(!shipment){$('draftStatus').textContent='請先輸入出貨單號。';return}
 for(let g of cards){
  g.shipment=shipment;g.mixedShipment=false;
  for(let r of g.rows)if(filledDetail(r))r.inventoryShipment=shipment
 }
 revokeApproval();renderInteractive()
};
$('sheetSelect').onchange=()=>{let i=Number($('sheetSelect').value);saveActive();activateSheet(i)};
$('sheetName').oninput=()=>{if(workSheets[activeSheet]){workSheets[activeSheet].name=$('sheetName').value;updateSheetControls()}};
$('newSheet').onclick=()=>{
 saveActive();let s=workSheets[activeSheet];if(!s)return;
 workSheets.push({...cloneWork(s),name:'盤點 '+(workSheets.length+1),cards:blankGrid()});
 activateSheet(workSheets.length-1)
};
$('sourceMore').onclick=()=>{previewLimit+=200;refreshWorkflow()};
// Recheck after edits, including edits that do not require re-rendering the card.
$('grid').addEventListener('change',()=>refreshWorkflow());
$('grid').addEventListener('input',()=>{if(workSheets.length)revokeApproval()});
function openDraftDb(){
 return new Promise((resolve,reject)=>{
  let req=indexedDB.open('marion-inventory-drafts',1);
  req.onupgradeneeded=()=>req.result.createObjectStore('drafts');
  req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
 })
}
async function draftOperation(write,value){
 let db=await openDraftDb();
 return new Promise((resolve,reject)=>{
  let tx=db.transaction('drafts',write?'readwrite':'readonly'),store=tx.objectStore('drafts');
  let req=write?store.put(value,'current'):store.get('current');
  tx.oncomplete=()=>{db.close();resolve(req.result)};
  tx.onerror=tx.onabort=()=>{db.close();reject(tx.error||Error('本機暫存失敗'))}
 })
}
$('saveDraft').onclick=async()=>{
 try{saveActive();await draftOperation(true,{version:1,activeSheet,workSheets:cloneWork(workSheets)});
  $('draftStatus').textContent='已暫存全部分頁至此瀏覽器。';
 }catch(e){$('draftStatus').textContent='暫存失敗：'+e.message}
};
$('restoreDraft').onclick=async()=>{
 try{
  let saved=await draftOperation(false);
  if(!saved||saved.version!==1||!saved.workSheets?.length){$('draftStatus').textContent='沒有本機暫存。';return}
  if(workSheets.length&&!confirm('載入暫存會取代目前畫面，是否繼續？'))return;
  workSheets=saved.workSheets;activateSheet(Math.min(saved.activeSheet||0,workSheets.length-1));
  $('draftStatus').textContent='已載入本機暫存。';
 }catch(e){$('draftStatus').textContent='載入暫存失敗：'+e.message}
};
async function multiSheetWorkbook(){
 let check=checkWorkflow();if(!check.ok)throw Error('請先完成所有資料核對。');
 let oldCards=cards,oldFatal=fatal,files={};
 for(let [k,b] of Object.entries(templateFiles))files[k]=Uint8Array.from(atob(b),c=>c.charCodeAt(0));
 let dec=new TextDecoder(),names=new Set(),sheetTags='',rels='',types='';
 try{
  let exportSheets=workSheets.filter(s=>s.cards.some(g=>g.rows.some(filledDetail)));
  for(let [i,s] of exportSheets.entries()){
   cards=cloneWork(s.cards).map(g=>({...g,rows:g.rows.filter(filledDetail)})).filter(g=>g.rows.length);
   fatal=false;
   let read=await unzip(await templateWorkbook().arrayBuffer());
   let n=i+1,path='xl/worksheets/sheet'+n+'.xml';
   files[path]=await read('xl/worksheets/sheet1.xml');
   if(n>1)files['xl/worksheets/_rels/sheet'+n+'.xml.rels']=files['xl/worksheets/_rels/sheet1.xml.rels'];
   let base=String(s.name||'盤點 '+n).replace(/[\\/?:*\[\]]/g,'_').slice(0,31)||'盤點 '+n,name=base,j=2;
   while(names.has(name.toUpperCase())){let suffix='_'+j++;name=base.slice(0,31-suffix.length)+suffix}
   names.add(name.toUpperCase());
   sheetTags+='<sheet name="'+esc(name)+'" sheetId="'+n+'" r:id="rIdSheet'+n+'"/>';
   rels+='<Relationship Id="rIdSheet'+n+'" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet'+n+'.xml"/>';
   if(n>1)types+='<Override PartName="/'+path+'" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>';
  }
 }finally{cards=oldCards;fatal=oldFatal}
 files['xl/workbook.xml']=dec.decode(files['xl/workbook.xml']).replace(/<sheets>[\s\S]*?<\/sheets>/,'<sheets>'+sheetTags+'</sheets>');
 files['xl/_rels/workbook.xml.rels']=dec.decode(files['xl/_rels/workbook.xml.rels']).replace(/<Relationship Id="rId1"[^>]*\/>/,rels);
 files['[Content_Types].xml']=dec.decode(files['[Content_Types].xml']).replace('</Types>',types+'</Types>');
 return zip(files)
}
$('download').onclick=async()=>{
 try{
  if(!approvedSignature||approvedSignature!==workflowSignature())throw Error('請先按「資料核對無誤」。');
  let blob=await multiSheetWorkbook(),url=URL.createObjectURL(blob),a=el('a');
  a.href=url;a.download='寫入盤點資料_完成.xlsx';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 }catch(e){$('validationStatus').textContent=e.message}
};
$('download').disabled=true;
