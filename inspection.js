const $ = (selector) => document.querySelector(selector);
const ENDPOINT_KEY = 'shipment-endpoint';
const state = { endpoint: localStorage.getItem(ENDPOINT_KEY) || '', busy: false };
const MODES = {
  168: {
    label: '168', target: '驗貨資料', read: 'getInspectionSource', start: 'startInspectionOutput',
    append: 'appendInspectionOutput', status: 'inspectionOutputStatus', poIndex: 5, materialIndex: 7,
    headers: (source) => source.headers || [], values: (row) => row.values.slice(0, 14)
  },
  mx: {
    label: 'MX', target: 'MX驗貨', read: 'getMxInspectionSource', start: 'startMxInspectionOutput',
    append: 'appendMxInspectionOutput', status: 'mxInspectionOutputStatus', poIndex: 0, materialIndex: 3,
    headers: (source) => source.headers || [], values: (row) => row.values
  }
};
function safeText(value) { return String(value ?? ''); }
function toast(message) {
  const el = $('#toast'); el.textContent = message; el.classList.add('show');
  clearTimeout(toast.timer); toast.timer = setTimeout(() => el.classList.remove('show'), 3200);
}
function setStatus(message, kind = '') {
  const el = $('#connectionStatus'); el.textContent = message; el.dataset.kind = kind;
}
function renderControls() {
  $('#sync168Button').disabled = !state.endpoint || state.busy;
  $('#syncMxButton').disabled = !state.endpoint || state.busy;
}
function api(action, data = {}, timeoutMs = 30000) {
  if (!state.endpoint) return Promise.reject(new Error('請先設定 Apps Script Web App 網址。'));
  const callbackName = `inspectionCallback_${Date.now()}_${Math.random().toString(36).slice(2)}`;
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
function firstPoRows(rows, poIndex, materialIndex, keepOnlyFirstRow) {
  const firstPoByMaterial = new Map();
  const firstRowByMaterial = new Map();
  rows.forEach((record) => {
    const po = String(record.values[poIndex] ?? '').trim();
    const material = String(record.values[materialIndex] ?? '').trim();
    if (!po || !material || firstPoByMaterial.has(material)) return;
    firstPoByMaterial.set(material, po);
    firstRowByMaterial.set(material, record);
  });
  const selected = keepOnlyFirstRow
    ? [...firstRowByMaterial.values()]
    : rows.filter(({ values }) => {
      const po = String(values[poIndex] ?? '').trim();
      const material = String(values[materialIndex] ?? '').trim();
      return Boolean(po && material && firstPoByMaterial.get(material) === po);
    });
  return { selected, materialCount: firstPoByMaterial.size };
}function renderPreview(headers, rows, valueMapper, targetName) {
  const headRow = document.createElement('tr');
  headers.forEach((header) => { const cell = document.createElement('th'); cell.textContent = safeText(header); headRow.appendChild(cell); });
  $('#previewHead').replaceChildren(headRow);
  const body = document.createDocumentFragment();
  rows.slice(0, 100).forEach((record) => {
    const row = document.createElement('tr');
    valueMapper(record).forEach((value) => { const cell = document.createElement('td'); cell.textContent = safeText(value); row.appendChild(cell); });
    body.appendChild(row);
  });
  $('#previewBody').replaceChildren(body);
  $('#previewNote').textContent = rows.length > 100 ? `以下顯示前 100 筆；「${targetName}」已寫入全部 ${rows.length} 筆。` : `共顯示 ${rows.length} 筆。`;
}
async function syncInspection(modeKey) {
  const mode = MODES[modeKey];
  if (!mode || !state.endpoint || state.busy) return;
  const columns = modeKey === '168' ? 'A–N 欄' : 'A–Q 全欄';
  if (!window.confirm(`將從「${mode.label}」分頁讀取 ${columns}，並更新「${mode.target}」分頁現有內容。是否繼續？`)) return;
  state.busy = true; renderControls(); setStatus(`正在讀取 ${mode.label} 分頁…`); $('#resultPanel').hidden = true;
  try {
    const source = await api(mode.read, {}, 120000);
    const rows = source.rows || [];
    const { selected, materialCount } = firstPoRows(rows, mode.poIndex, mode.materialIndex, modeKey === 'mx');
    await api(mode.start, {}, 60000);
    const chunkSize = 100;
    for (let i = 0; i < selected.length; i += chunkSize) {
      const chunk = selected.slice(i, i + chunkSize).map((row) => row.rowNumber);
      await api(mode.append, { rowNumbers: chunk }, 60000);
      setStatus(`正在寫入「${mode.target}」：${Math.min(i + chunk.length, selected.length)} / ${selected.length} 筆…`);
    }
    const output = await api(mode.status, {}, 60000);
    $('#resultPanel').hidden = false;
    $('#resultSummary').textContent = `「${mode.target}」已寫入 ${output.rowCount} 筆資料`;
    $('#resultDetails').textContent = modeKey === 'mx'
      ? `來源：MX；每種料號只保留第一筆 A–Q 資料，共 ${materialCount} 種料號。`
      : `來源：168；保留 ${materialCount} 種物料的首個採購單號及其資料列。`;
    $('#outputLink').href = output.url; $('#outputLink').textContent = `開啟「${mode.target}」`;
    renderPreview(mode.headers(source), selected, mode.values, mode.target);
    if (output.rowCount !== selected.length) throw new Error(`目的分頁實際有 ${output.rowCount} 筆，篩選結果為 ${selected.length} 筆。請開啟目的分頁確認。`);
    setStatus(`已確認寫入「${mode.target}」：${output.rowCount} 筆`, 'success');
    toast(`已寫入並核對 ${output.rowCount} 筆資料`);
  } catch (error) { setStatus(error.message, 'error'); toast(error.message); }
  finally { state.busy = false; renderControls(); }
}
$('#connectionForm').addEventListener('submit', (event) => {
  event.preventDefault(); state.endpoint = $('#endpointInput').value.trim();
  localStorage.setItem(ENDPOINT_KEY, state.endpoint); setStatus('已儲存連線網址，現在可以同步。', 'success'); renderControls();
});
$('#sync168Button').addEventListener('click', () => syncInspection('168'));
$('#syncMxButton').addEventListener('click', () => syncInspection('mx'));
$('#endpointInput').value = state.endpoint;
if (state.endpoint) setStatus('已載入出貨工作台的連線網址。', 'success');
renderControls();




