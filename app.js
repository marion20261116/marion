const FIELDS_067 = [
  { key: 'po', label: '客戶採購單號', column: 'A' },
  { key: 'pallet', label: '棧板號碼', column: 'C' },
  { key: 'palletId', label: '棧板 ID', column: 'R', type: 'select' },
  { key: 'description', label: '物料說明', column: 'E', wide: true },
  { key: 'sku', label: 'SKU', column: 'F' },
  { key: 'customerSku', label: '客戶品號', column: 'G' },
  { key: 'cartonStart', label: '箱號開始', column: 'H' },
  { key: 'cartonEnd', label: '箱號結束', column: 'I' },
  { key: 'volume', label: '單材積', column: 'M', type: 'number' },
  { key: 'grossWeight', label: '單毛重', column: 'N', type: 'number' },
  { key: 'quantity', label: '支數', column: 'P', type: 'number' }
];
const FIELDS_066 = FIELDS_067.concat([
  { key: 'packingQuantity', label: '裝箱數量（J）', column: 'J', type: 'number' },
  { key: 'packageMethod', label: '包裝方式（Q）', column: 'Q' }
]);
const $ = (selector) => document.querySelector(selector);
const savedSheet = localStorage.getItem('shipment-sheet') || '067';
const state = { endpoint: localStorage.getItem('shipment-endpoint') || '', sheetName: savedSheet === '066' ? '066' : '067', records: [], selected: new Set(), query: '', busy: false, batchRun: null, slatRun: null };

function safeText(value) { return String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[char])); }
function toast(message) { const el = $('#toast'); el.textContent = message; el.classList.add('show'); clearTimeout(toast.timer); toast.timer = setTimeout(() => el.classList.remove('show'), 2800); }
function setStatus(message, kind = '') { const el = $('#connectionStatus'); el.textContent = message; el.dataset.kind = kind; }
function activeFields() { return state.sheetName === '066' ? FIELDS_066 : FIELDS_067; }
function filteredRecords() { const query = state.query.trim().toLocaleLowerCase(); return state.records.filter((record) => !query || activeFields().some((field) => String(record[field.key] ?? '').toLocaleLowerCase().includes(query))); }
function printMetadata() {
  const parts = $('#printDate').value.split('-');
  const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const date = parts.length === 3 ? `${Number(parts[2])}-${months[Number(parts[1]) - 1]}-${parts[0].slice(-2)}` : '';
  return { date, pov: $('#printPov').value.trim(), totalCartons: Number($('#totalCartons').value), totalPallets: Number($('#totalPallets').value), totalVolume: Number($('#totalVolume').value) };
}
function hasPrintMetadata(type = 'standard') {
  if (type === 'slat' && state.sheetName === '066') return true;
  const m = printMetadata();
  const common = Boolean(m.date && m.pov && $('#totalCartons').value && $('#totalPallets').value && Number.isInteger(m.totalCartons) && m.totalCartons > 0 && Number.isInteger(m.totalPallets) && m.totalPallets > 0);
  return type === 'slat' ? common : common && Boolean($('#totalVolume').value) && Number.isFinite(m.totalVolume) && m.totalVolume >= 0;
}
function parseNumberSpan(value, label, rowNumber) {
  const raw = String(value ?? '').trim().replace(/[–—]/g, '-');
  const match = raw.match(/^(\d+)(?:\s*-\s*(\d+))?$/);
  if (!match) throw new Error(`第 ${rowNumber} 列的 ${label}「${raw}」不是有效整數或範圍。`);
  const start = Number(match[1]); const end = match[2] ? Number(match[2]) : start;
  if (end < start) throw new Error(`第 ${rowNumber} 列的 ${label} 結束值小於開始值。`);
  return { start, end, count: end - start + 1, isRange: Boolean(match[2]) };
}
function palletAssignments(record) {
  const row = Number(record.rowNumber);
  const pallets = parseNumberSpan(record.pallet, 'C 欄棧板號碼', row);
  const startText = String(record.cartonStart ?? '').trim(); const endText = String(record.cartonEnd ?? '').trim();
  if (!startText || !endText) throw new Error(`第 ${row} 列缺少 H/I 欄箱號。`);
  if (!pallets.isRange) return [{ pallet: String(pallets.start), cartonStart: record.cartonStart, cartonEnd: record.cartonEnd }];
  const cartons = parseNumberSpan(startText, 'H 欄箱號開始', row);
  const lastCarton = parseNumberSpan(endText, 'I 欄箱號結束', row);
  if (cartons.count !== 1 || lastCarton.count !== 1) throw new Error(`第 ${row} 列的 H、I 欄請各填一個箱號。`);
  const cartonCount = lastCarton.start - cartons.start + 1;
  if (lastCarton.start < cartons.start || cartonCount !== pallets.count * 2) {
    throw new Error(`第 ${row} 列 C 欄有 ${pallets.count} 個棧板，H–I 箱號需剛好涵蓋 ${pallets.count * 2} 個連續箱號。`);
  }
  return Array.from({ length: pallets.count }, (_, index) => ({
    pallet: String(pallets.start + index),
    cartonStart: String(cartons.start + index * 2),
    cartonEnd: String(cartons.start + index * 2 + 1)
  }));
}
function selectedPalletGroups(rowNumbers) {
  if (state.sheetName === '066') return selectedSlat066PalletGroups(rowNumbers);
  const selected = new Set(rowNumbers); const groups = new Map();
  for (const record of state.records) {
    const row = Number(record.rowNumber); if (!selected.has(row)) continue;
    for (const assignment of palletAssignments(record)) {
      const key = `${String(record.po ?? '')}\u0000${assignment.pallet}`;
      if (!groups.has(key)) groups.set(key, { pallet: assignment.pallet, po: String(record.po ?? ''), entries: [] });
      groups.get(key).entries.push({ rowNumber: row, cartonStart: assignment.cartonStart, cartonEnd: assignment.cartonEnd });
    }
  }
  return [...groups.values()].sort((a,b) => Number(a.pallet) - Number(b.pallet) || a.pallet.localeCompare(b.pallet));
}
function selectedSlat066PalletGroups(rowNumbers) {
  const selected = new Set(rowNumbers); const groups = new Map();
  for (const record of state.records) {
    const row = Number(record.rowNumber); if (!selected.has(row)) continue;
    const pallets = parseNumberSpan(record.pallet, 'C 欄棧板號碼', row);
    for (let palletNumber = pallets.start; palletNumber <= pallets.end; palletNumber++) {
      const pallet = String(palletNumber); const po = String(record.po ?? ''); const key = `${po}\u0000${pallet}`;
      if (!groups.has(key)) groups.set(key, { pallet, po, entries: [] });
      groups.get(key).entries.push({ rowNumber: row });
    }
  }
  return [...groups.values()].sort((a,b) => Number(a.pallet) - Number(b.pallet) || a.pallet.localeCompare(b.pallet));
}

function render() {
  const rows = filteredRecords(); const body = $('#tableBody'); const fields = activeFields();
  $('#tableHead').innerHTML = `<tr><th><input id="selectAll" type="checkbox" aria-label="選取目前顯示的全部資料"></th>${fields.map((field) => `<th>${safeText(field.label)}</th>`).join('')}<th>操作</th></tr>`;
  $('#recordCount').textContent = `${rows.length} 筆資料`;
  let selectedPalletCount = 0;
  if (state.selected.size) {
    try { selectedPalletCount = selectedPalletGroups([...state.selected]).length; } catch (_) { /* The generator will report the invalid row when started. */ }
  }
  $('#selectedCount').textContent = state.selected.size ? `(${selectedPalletCount} 棧板)` : '';
  $('#documentButton').hidden = state.sheetName === '066';
  $('#documentButton').disabled = state.sheetName === '066' || !state.endpoint || !state.selected.size || !hasPrintMetadata('standard') || state.busy;
  const slatButton = $('#slatDocumentButton');
  if (slatButton) slatButton.disabled = !state.endpoint || !state.selected.size || !hasPrintMetadata('slat') || state.busy;
  $('#printSettings').hidden = state.sheetName === '066';
  $('#sheetSelect').value = state.sheetName;
  $('#newButton').disabled = !state.endpoint || state.busy;
  $('#selectAll').checked = rows.length > 0 && rows.every((row) => state.selected.has(Number(row.rowNumber)));
  $('#emptyState').hidden = rows.length > 0;
  if (!rows.length) { body.innerHTML = `<tr><td colspan="${fields.length + 2}" class="empty">${state.records.length ? '沒有符合的資料。' : `連線後會在「${state.sheetName}」分頁顯示資料。`}</td></tr>`; return; }
  body.innerHTML = rows.map((row) => `<tr><td><input type="checkbox" data-select="${Number(row.rowNumber)}" aria-label="選取第 ${Number(row.rowNumber)} 列" ${state.selected.has(Number(row.rowNumber)) ? 'checked' : ''}></td>${fields.map((field) => `<td title="${safeText(row[field.key])}">${safeText(row[field.key])}</td>`).join('')}<td><button class="row-action" data-edit="${Number(row.rowNumber)}">編輯</button></td></tr>`).join('');
}

function api(action, data = {}, timeoutMs = 25000) {
  if (!state.endpoint) return Promise.reject(new Error('請先設定 Apps Script Web App 網址。'));
  const callbackName = `gasCallback_${Date.now()}_${Math.random().toString(36).slice(2)}`;
  const script = document.createElement('script'); let timer;
  return new Promise((resolve, reject) => {
    const cleanup = () => { clearTimeout(timer); delete window[callbackName]; script.remove(); };
    window[callbackName] = (result) => { cleanup(); if (result?.ok) resolve(result); else reject(new Error(result?.error || '伺服器發生錯誤。')); };
    const params = new URLSearchParams({ action, callback: callbackName, payload: JSON.stringify(data) });
    script.src = `${state.endpoint}${state.endpoint.includes('?') ? '&' : '?'}${params}`;
    script.onerror = () => { cleanup(); reject(new Error('無法連線至 Apps Script，請確認網址與部署權限。')); };
    timer = setTimeout(() => { cleanup(); reject(new Error('連線逾時，請稍後重試。')); }, timeoutMs);
    document.head.appendChild(script);
  });
}

async function loadRecords() {
  if (!state.endpoint) return;
  state.busy = true; render(); setStatus('正在讀取試算表…');
  try { const result = await api('list', { sheetName: state.sheetName }); state.records = result.records || []; state.selected.clear(); setStatus(`已載入「${state.sheetName}」分頁 ${state.records.length} 筆資料`, 'success'); render(); }
  catch (error) { setStatus(error.message, 'error'); toast(error.message); }
  finally { state.busy = false; render(); }
}

function openForm(record = {}) {
  const fields = activeFields();
  $('#recordForm').reset(); $('#recordForm [name="rowNumber"]').value = record.rowNumber || '';
  $('#dialogTitle').textContent = record.rowNumber ? `編輯資料 · 第 ${record.rowNumber} 列` : '新增資料';
  $('#formFields').innerHTML = fields.map((field) => field.type === 'select'
    ? `<label class="${field.wide ? 'wide' : ''}">${field.label}<select name="${field.key}" required><option value="">選擇棧板 ID</option><option value="1" ${String(record[field.key]) === '1' ? 'selected' : ''}>1</option><option value="2" ${String(record[field.key]) === '2' ? 'selected' : ''}>2</option><option value="1,2" ${String(record[field.key]).replace(/\s/g,'') === '1,2' ? 'selected' : ''}>1,2</option></select></label>`
    : `<label class="${field.wide ? 'wide' : ''}">${field.label}<input name="${field.key}" type="${field.type || 'text'}" ${field.type === 'number' ? 'step="any"' : ''} value="${safeText(record[field.key])}" required></label>`).join('');
  $('#recordDialog').showModal();
}

$('#connectionForm').addEventListener('submit', (event) => { event.preventDefault(); state.endpoint = $('#endpointInput').value.trim(); localStorage.setItem('shipment-endpoint', state.endpoint); loadRecords(); });
$('#reloadButton').addEventListener('click', loadRecords);
$('#searchInput').addEventListener('input', (event) => { state.query = event.target.value; render(); });
$('#sheetSelect').addEventListener('change', (event) => {
  state.sheetName = event.target.value === '066' ? '066' : '067';
  localStorage.setItem('shipment-sheet', state.sheetName);
  state.records = []; state.selected.clear(); state.batchRun = null; state.slatRun = null;
  $('#documentLinks').innerHTML = '';
  render(); loadRecords();
});
$('#newButton').addEventListener('click', () => openForm());
function sameRows(a, b) { return a.length === b.length && a.every((row, index) => row === b[index]); }
function setGenerationProgress(run, message) {
  const percent = Math.round((run.nextIndex / run.groups.length) * 100);
  $('#generationPanel').hidden = false;
  $('#generationStatus').textContent = message || `已完成 ${run.nextIndex} / ${run.groups.length} 個棧板`;
  $('#generationProgress').value = percent;
  $('#generationPercent').textContent = `${percent}%`;
  const links = [];
  if (run.docUrl) links.push(`<li><span>Google 文件（${run.pageCount} 頁）</span><a href="${safeText(run.docUrl)}" target="_blank" rel="noopener">${safeText(run.name)} ↗</a></li>`);
  $('#documentLinks').innerHTML = links.join('');
}
function startGeneration(rowNumbers, groups, metadata, pageCount) {
  return { rowNumbers, groups, metadata, pageCount, nextIndex: 0, docId: '', docUrl: '', name: '', completed: false };
}
async function generateAll(type = 'standard') {
  const selectedRows = [...state.selected].sort((a, b) => a - b);
  if (!selectedRows.length || state.busy) return;
  if (!hasPrintMetadata(type)) {
    const required = type === 'slat' ? '日期、POV、總箱號及總棧板號' : '日期、POV、總箱號、總棧板號及總材積';
    toast(`請填妥${required}。`); return;
  }
  let groups;
  try { groups = selectedPalletGroups(selectedRows); }
  catch (error) { toast(error.message); setStatus(error.message, 'error'); return; }
  const metadata = printMetadata();
  const runKey = type === 'slat' ? 'slatRun' : 'batchRun';
  const pageCount = groups.length * (type === 'slat' ? 1 : 2);
  const currentRun = state[runKey];
  const sameRun = currentRun && sameRows(currentRun.rowNumbers, selectedRows) && JSON.stringify(currentRun.metadata) === JSON.stringify(metadata);
  if (!sameRun || currentRun.completed) {
    state[runKey] = startGeneration(selectedRows, groups, metadata, pageCount);
    $('#documentLinks').innerHTML = '';
  }
  const run = state[runKey];
  state.busy = true; render();
  try {
    if (!run.docId) {
      const firstRecord = state.records.find((record) => Number(record.rowNumber) === selectedRows[0]);
      const action = type === 'slat' ? (state.sheetName === '066' ? 'startSlat066' : 'startSlat') : 'start';
      const started = await api(action, { metadata: run.metadata, po: firstRecord?.po || '', totalPages: run.pageCount }, 60000);
      run.docId = started.docId; run.docUrl = started.url; run.name = started.name;
      setGenerationProgress(run, '文件已建立，正在填入全部棧板資料…');
    }
    // 10 pallet groups = 20 packing-list pages per Apps Script request.
    const internalChunkSize = 10;
    while (run.nextIndex < run.groups.length) {
      const start = run.nextIndex;
      const end = Math.min(start + internalChunkSize, run.groups.length);
      const palletGroups = run.groups.slice(start, end);
      const verb = type === 'slat' ? '產生板條明細' : '將全部棧板資料寫入同一份文件';
      setGenerationProgress(run, `正在${verb}（完成 ${run.nextIndex} / ${run.groups.length} 個）…`);
      const action = type === 'slat' ? (state.sheetName === '066' ? 'appendSlat066' : 'appendSlat') : 'append';
      await api(action, { docId: run.docId, palletGroups, metadata: run.metadata, firstChunk: start === 0, sheetName: state.sheetName }, 300000);
      run.nextIndex = end;
      setGenerationProgress(run, `已寫入 ${run.nextIndex} / ${run.groups.length} 個棧板`);
    }
    run.completed = true;
    const label = type === 'slat' ? `板條明細 ${state.sheetName}` : '正側麥';
    setGenerationProgress(run, `全部完成：${run.groups.length} 個棧板，${label} Google 文件已建立`);
    toast(`${label} Google 文件已產生`);
  } catch (error) {
    const resumeButton = type === 'slat' ? '下載板條明細' : '下載正側麥';
    setGenerationProgress(run, `產生中斷：${error.message}；已完成 ${run.nextIndex} / ${run.groups.length} 個棧板。再按「${resumeButton}」可從中斷處繼續。`);
    toast(error.message);
  } finally {
    state.busy = false; render();
  }
}
$('#documentButton').addEventListener('click', () => generateAll('standard'));
const slatButton = $('#slatDocumentButton');
if (slatButton) slatButton.addEventListener('click', () => generateAll('slat'));
['printDate','printPov','totalCartons','totalPallets','totalVolume'].forEach((id) => $(`#${id}`).addEventListener('input', render));
// The select-all checkbox is rebuilt by render(), so listen on its stable parent.
$('#tableHead').addEventListener('change', (event) => {
  if (event.target.id !== 'selectAll') return;
  for (const row of filteredRecords()) event.target.checked ? state.selected.add(Number(row.rowNumber)) : state.selected.delete(Number(row.rowNumber));
  render();
});
$('#tableBody').addEventListener('click', (event) => { const button = event.target.closest('[data-edit]'); if (button) openForm(state.records.find((row) => Number(row.rowNumber) === Number(button.dataset.edit))); });
$('#tableBody').addEventListener('change', (event) => { const box = event.target.closest('[data-select]'); if (!box) return; const row = Number(box.dataset.select); box.checked ? state.selected.add(row) : state.selected.delete(row); render(); });
$('#recordForm').addEventListener('submit', async (event) => {
  event.preventDefault(); const form = new FormData(event.currentTarget); const fields = activeFields(); const record = Object.fromEntries(fields.map((field) => [field.key, form.get(field.key)]));
  for (const field of fields.filter((item) => item.type === 'number')) record[field.key] = Number(record[field.key]);
  const rowNumber = Number(form.get('rowNumber')); $('#saveButton').disabled = true;
  try { await api(rowNumber ? 'update' : 'create', rowNumber ? { sheetName: state.sheetName, rowNumber, record } : { sheetName: state.sheetName, record }); $('#recordDialog').close(); toast('資料已儲存'); await loadRecords(); }
  catch (error) { toast(error.message); }
  finally { $('#saveButton').disabled = false; }
});
document.querySelectorAll('[data-close]').forEach((button) => button.addEventListener('click', () => $('#recordDialog').close()));

$('#endpointInput').value = state.endpoint;
$('#sheetSelect').value = state.sheetName;
const today = new Date();
$('#printDate').value = new Date(today.getTime() - today.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
if (state.endpoint) loadRecords(); else render();
