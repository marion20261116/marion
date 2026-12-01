/**
 * Google Apps Script backend for the GitHub Pages shipment workspace.
 * Configure the spreadsheet ID and both Google Docs template IDs below, then deploy as a Web App.
 */
const CONFIG = {
  SPREADSHEET_ID: '1Uyu4xe4QL8EqEtMlttxQl_sl-U-l125FpIGzcl0Jy60',
  INSPECTION_SOURCE_SHEET: '168',
  INSPECTION_TARGET_SHEET: '驗貨資料',
  SHEET_NAME: '表頭資料',
  TEMPLATE_DOC_ID: '1ECcJqBmB0XClkEad2MyYTwVPlbZ0ioYBoqBTmUwBupg',
  SLAT_TEMPLATE_DOC_ID: '1dR20POWuJnXw-VxsQTXiuBKPnwmoo4e8tN24fKzu0Ac',
  OUTPUT_FOLDER_ID: '', // Optional. Leave blank to save in the executing user's My Drive.
  HEADER_ROW: 1
};

// Only the requested sheet columns are read or written. All other columns remain untouched.
const FIELDS = [
  { key: 'po', label: '客戶採購單號', column: 1 },
  { key: 'pallet', label: '棧板號碼', column: 3 },
  { key: 'description', label: '物料說明', column: 5 },
  { key: 'sku', label: 'SKU', column: 6 },
  { key: 'customerSku', label: '客戶品號', column: 7 },
  { key: 'cartonStart', label: '箱號開始', column: 8 },
  { key: 'cartonEnd', label: '箱號結束', column: 9 },
  { key: 'volume', label: '單材積', column: 13 },
  { key: 'grossWeight', label: '單毛重', column: 14 },
  { key: 'quantity', label: '支數', column: 16 },
  { key: 'palletId', label: '棧板 ID', column: 18 }
];

function doGet(e) { return dispatch_(e); }
function doPost(e) { return dispatch_(e); }

function dispatch_(e) {
  const params = (e && e.parameter) || {};
  const callback = params.callback || '';
  try {
    const payload = params.payload ? JSON.parse(params.payload) : {};
    let result;
    switch (params.action) {
      case 'list': result = { records: listRecords_() }; break;
      case 'getInspectionSource': result = readInspectionSource_(); break;
      case 'startInspectionOutput': result = startInspectionOutput_(); break;
      case 'appendInspectionOutput': result = appendInspectionOutput_(payload.rowNumbers || []); break;
      case 'inspectionOutputStatus': result = inspectionOutputStatus_(); break;
      case 'getMxInspectionSource': result = readMxInspectionSource_(); break;
      case 'startMxInspectionOutput': result = startMxInspectionOutput_(); break;
      case 'appendMxInspectionOutput': result = appendMxInspectionOutput_(payload.rowNumbers || []); break;
      case 'mxInspectionOutputStatus': result = mxInspectionOutputStatus_(); break;
      case 'create': result = { record: saveRecord_(0, payload.record) }; break;
      case 'update': result = { record: saveRecord_(payload.rowNumber, payload.record) }; break;
      case 'start': result = startDocument_(payload.metadata || {}, payload.po || '', payload.totalPages || 0); break;
      case 'append': result = appendDocumentPages_(payload.docId, payload.palletGroups || [], payload.metadata || {}, Boolean(payload.firstChunk)); break;
      case 'startSlat': result = startDocument_(payload.metadata || {}, payload.po || '', payload.totalPages || 0, 'slat'); break;
      case 'appendSlat': result = appendDocumentPages_(payload.docId, payload.palletGroups || [], payload.metadata || {}, Boolean(payload.firstChunk), 'slat'); break;
      default: throw new Error('不支援的操作。');
    }
    return respond_({ ok: true, ...result }, callback);
  } catch (error) {
    return respond_({ ok: false, error: error.message || String(error) }, callback);
  }
}

function respond_(result, callback) {
  const json = JSON.stringify(result);
  if (callback) {
    if (!/^[A-Za-z_$][\w$]*$/.test(callback)) throw new Error('無效的 callback 名稱。');
    return ContentService.createTextOutput(callback + '(' + json + ');').setMimeType(ContentService.MimeType.JAVASCRIPT);
  }
  return ContentService.createTextOutput(json).setMimeType(ContentService.MimeType.JSON);
}

function sheet_() {
  if (CONFIG.SPREADSHEET_ID.indexOf('PASTE_') === 0) throw new Error('請先在 Code.gs 設定試算表 ID。');
  const sheet = SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID).getSheetByName(CONFIG.SHEET_NAME);
  if (!sheet) throw new Error('找不到工作表：' + CONFIG.SHEET_NAME);
  return sheet;
}

function listRecords_() {
  const sheet = sheet_(); const lastRow = sheet.getLastRow();
  if (lastRow <= CONFIG.HEADER_ROW) return [];
  const range = sheet.getRange(CONFIG.HEADER_ROW + 1, 1, lastRow - CONFIG.HEADER_ROW, 18);
  const values = range.getValues();
  const displayValues = range.getDisplayValues();
  return values.map((row, index) => rowToRecord_(row, CONFIG.HEADER_ROW + index + 1, displayValues[index]));
}

function rowToRecord_(row, rowNumber, displayRow) {
  const record = { rowNumber: rowNumber };
  FIELDS.forEach((field) => {
    const value = row[field.column - 1];
    // C may be date-typed internally even when its visible value is a pallet range such as "5-6".
    record[field.key] = field.key === 'pallet' && displayRow ? displayRow[field.column - 1] : value instanceof Date ? value.toISOString() : value;
  });
  return record;
}

function saveRecord_(rowNumber, record) {
  if (!record || typeof record !== 'object') throw new Error('資料內容格式錯誤。');
  const sheet = sheet_(); const targetRow = Number(rowNumber) || Math.max(sheet.getLastRow() + 1, CONFIG.HEADER_ROW + 1);
  if (targetRow <= CONFIG.HEADER_ROW) throw new Error('不可覆寫標題列。');
  FIELDS.forEach((field) => {
    const cell = sheet.getRange(targetRow, field.column);
    if (field.key === 'pallet') cell.setNumberFormat('@');
    cell.setValue(record[field.key] == null ? '' : record[field.key]);
  });
  const range = sheet.getRange(targetRow, 1, 1, 18);
  return rowToRecord_(range.getValues()[0], targetRow, range.getDisplayValues()[0]);
}

function inspectionSource_() {
  const book = SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID);
  const sheet = book.getSheetByName(CONFIG.INSPECTION_SOURCE_SHEET);
  if (!sheet) throw new Error('找不到來源分頁：' + CONFIG.INSPECTION_SOURCE_SHEET);
  return { book: book, sheet: sheet };
}

function readInspectionSource_() {
  const source = inspectionSource_().sheet;
  const lastRow = source.getLastRow();
  if (lastRow < 1) throw new Error('來源分頁沒有標題列。');
  const values = source.getRange(1, 1, lastRow, 14).getValues();
  return {
    headers: values[0],
    rows: values.slice(1).map((row, index) => ({ rowNumber: index + 2, values: row }))
  };
}

function startInspectionOutput_() {
  const context = inspectionSource_();
  const source = context.sheet;
  const header = source.getRange(1, 1, 1, 14).getValues()[0];
  let target = context.book.getSheetByName(CONFIG.INSPECTION_TARGET_SHEET);
  if (!target) target = context.book.insertSheet(CONFIG.INSPECTION_TARGET_SHEET);
  target.clearContents();
  target.getRange(1, 1, 1, 14).setValues([header]);
  return { targetSheet: CONFIG.INSPECTION_TARGET_SHEET };
}

function appendInspectionOutput_(rowNumbers) {
  if (!Array.isArray(rowNumbers) || !rowNumbers.length || rowNumbers.length > 100) throw new Error('驗貨資料寫入筆數超出允許範圍。');
  const context = inspectionSource_();
  const source = context.sheet;
  const target = context.book.getSheetByName(CONFIG.INSPECTION_TARGET_SHEET);
  if (!target) throw new Error('請先建立驗貨資料分頁。');
  const lastRow = source.getLastRow();
  const numbers = rowNumbers.map(Number);
  if (numbers.some((row) => !Number.isInteger(row) || row < 2 || row > lastRow)) throw new Error('來源資料列號無效，請重新同步。');
  const rows = numbers.map((row) => source.getRange(row, 1, 1, 14).getValues()[0]);
  const startRow = Math.max(target.getLastRow() + 1, 2);
  target.getRange(startRow, 1, rows.length, 14).setValues(rows);
  return { written: rows.length };
}
function inspectionOutputStatus_() {
  const context = inspectionSource_();
  const target = context.book.getSheetByName(CONFIG.INSPECTION_TARGET_SHEET);
  if (!target) throw new Error('找不到目的分頁：' + CONFIG.INSPECTION_TARGET_SHEET);
  SpreadsheetApp.flush();
  const lastRow = target.getLastRow();
  return {
    targetSheet: CONFIG.INSPECTION_TARGET_SHEET,
    rowCount: Math.max(lastRow - 1, 0),
    url: context.book.getUrl() + '#gid=' + target.getSheetId()
  };
}
function mxInspectionSource_() {
  const book = SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID);
  const sheet = book.getSheetByName('MX');
  if (!sheet) throw new Error('找不到來源分頁：MX');
  return { book: book, sheet: sheet };
}

function readMxInspectionSource_() {
  const source = mxInspectionSource_().sheet;
  const lastRow = source.getLastRow();
  if (lastRow < 1) throw new Error('MX 分頁沒有標題列。');
  const values = source.getRange(1, 1, lastRow, 17).getValues();
  return {
    headers: values[0],
    rows: values.slice(1).map((row, index) => ({ rowNumber: index + 2, values: row }))
  };
}

function startMxInspectionOutput_() {
  const context = mxInspectionSource_();
  const header = context.sheet.getRange(1, 1, 1, 17).getValues()[0];
  let target = context.book.getSheetByName('MX驗貨');
  if (!target) target = context.book.insertSheet('MX驗貨');
  target.clearContents();
  target.getRange(1, 1, 1, 17).setValues([header]);
  return { targetSheet: 'MX驗貨' };
}

function appendMxInspectionOutput_(rowNumbers) {
  if (!Array.isArray(rowNumbers) || !rowNumbers.length || rowNumbers.length > 100) throw new Error('MX 驗貨資料寫入筆數超出允許範圍。');
  const context = mxInspectionSource_();
  const source = context.sheet;
  const target = context.book.getSheetByName('MX驗貨');
  if (!target) throw new Error('請先建立 MX驗貨分頁。');
  const lastRow = source.getLastRow();
  const numbers = rowNumbers.map(Number);
  if (numbers.some((row) => !Number.isInteger(row) || row < 2 || row > lastRow)) throw new Error('MX 來源資料列號無效，請重新同步。');
  const rows = numbers.map((rowNumber) => {
    return source.getRange(rowNumber, 1, 1, 17).getValues()[0];
  });
  const startRow = Math.max(target.getLastRow() + 1, 2);
  target.getRange(startRow, 1, rows.length, 17).setValues(rows);
  return { written: rows.length };
}

function mxInspectionOutputStatus_() {
  const context = mxInspectionSource_();
  const target = context.book.getSheetByName('MX驗貨');
  if (!target) throw new Error('找不到目的分頁：MX驗貨');
  SpreadsheetApp.flush();
  return {
    targetSheet: 'MX驗貨',
    rowCount: Math.max(target.getLastRow() - 1, 0),
    url: context.book.getUrl() + '#gid=' + target.getSheetId()
  };
}
function templateDocId_(docType) {
  return docType === 'slat' ? CONFIG.SLAT_TEMPLATE_DOC_ID : CONFIG.TEMPLATE_DOC_ID;
}

function validateTemplate_(templateId) {
  if (!templateId || templateId.indexOf('PASTE_') === 0) throw new Error('請先在 Code.gs 設定 Google 文件範本 ID。');
  const templateDoc = DocumentApp.openById(templateId);
  if (templateDoc.getBody().getText().indexOf('{{carton_no}}') < 0) throw new Error('文件範本缺少明細標記 {{carton_no}}。請在明細表範本列加入標記後再試。');
  return templateDoc;
}

function startDocument_(metadata, po, totalPages, docType) {
  validatePrintMetadata_(metadata, docType);
  const templateId = templateDocId_(docType);
  const template = DriveApp.getFileById(templateId);
  validateTemplate_(templateId);
  const safePo = String(po || Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyyMMdd_HHmm')).replace(/[\\/:*?"<>|]/g, '_');
  const prefix = docType === 'slat' ? 'Packing_List_板條列印_' : 'Packing_List_';
  const name = prefix + safePo + '_共' + Number(totalPages) + '頁';
  const copy = CONFIG.OUTPUT_FOLDER_ID ? template.makeCopy(name, DriveApp.getFolderById(CONFIG.OUTPUT_FOLDER_ID)) : template.makeCopy(name);
  return { docId: copy.getId(), url: copy.getUrl(), name: name };
}

function appendDocumentPages_(docId, palletGroups, metadata, firstChunk, docType) {
  if (!docId) throw new Error('缺少 Google 文件 ID。');
  validatePrintMetadata_(metadata, docType);
  if (!Array.isArray(palletGroups) || !palletGroups.length) throw new Error('請至少選取一個棧板。');
  const requested = Array.from(new Set(palletGroups.flatMap((group) => (group.entries || []).map((entry) => Number(entry.rowNumber))))).filter((n) => n > CONFIG.HEADER_ROW);
  if (!requested.length) throw new Error('所選棧板沒有可列印的明細。');
  const byRow = new Map(listRecords_().map((record) => [record.rowNumber, record]));
  const records = requested.map((row) => byRow.get(row)).filter(Boolean);
  if (records.length !== requested.length) throw new Error('有選取的列已不存在，請重新載入資料。');
  const pages = docType === 'slat' ? buildSlatPages_(palletGroups, byRow) : buildPackingPages_(palletGroups, byRow);
  const doc = DocumentApp.openById(docId);
  if (docType === 'slat') renderSlatPages_(doc, pages, metadata, firstChunk, templateDocId_(docType));
  else renderPackingPages_(doc, pages, metadata, firstChunk);
  doc.saveAndClose();
  return { pagesAdded: pages.length };
}

function validatePrintMetadata_(metadata, docType) {
  if (!metadata || !metadata.date || !/^\d{1,2}-[A-Za-z]{3}-\d{2}$/.test(String(metadata.date))) throw new Error('請輸入日期，格式需為日-MMM-年末兩碼。');
  if (!String(metadata.pov || '').trim()) throw new Error('請輸入 POV。');
  if (!Number.isInteger(Number(metadata.totalCartons)) || !(Number(metadata.totalCartons) > 0)) throw new Error('總箱號必須是大於 0 的整數。');
  if (!Number.isInteger(Number(metadata.totalPallets)) || !(Number(metadata.totalPallets) > 0)) throw new Error('總棧板號必須是大於 0 的整數。');
  if (docType !== 'slat' && (!Number.isFinite(Number(metadata.totalVolume)) || Number(metadata.totalVolume) < 0)) throw new Error('總材積格式錯誤。');
}

function normalizedId_(value) { return String(value == null ? '' : value).replace(/\s/g, '').replace(/，/g, ','); }
function parseNumberSpan_(value, label, rowNumber) {
  const raw = String(value == null ? '' : value).trim().replace(/[–—]/g, '-');
  const match = raw.match(/^(\d+)(?:\s*-\s*(\d+))?$/);
  if (!match) throw new Error('第 ' + rowNumber + ' 列的 ' + label + '「' + raw + '」不是有效整數或範圍。');
  const start = Number(match[1]); const end = match[2] ? Number(match[2]) : start;
  if (end < start) throw new Error('第 ' + rowNumber + ' 列的 ' + label + ' 結束值小於開始值。');
  return { start: start, end: end, count: end - start + 1, isRange: Boolean(match[2]) };
}
function sameCarton_(a, b) {
  const left = String(a == null ? '' : a).trim(); const right = String(b == null ? '' : b).trim();
  const leftNumber = Number(left); const rightNumber = Number(right);
  return left && right && Number.isFinite(leftNumber) && Number.isFinite(rightNumber) ? leftNumber === rightNumber : left === right;
}

function buildPackingPages_(palletGroups, byRow) {
  const groups = new Map();
  palletGroups.forEach((spec) => {
    const pallet = String(spec.pallet == null ? '' : spec.pallet).trim();
    if (!pallet) throw new Error('棧板分組缺少棧板號碼。');
    const groupKey = String(spec.po || '') + '\u0000' + pallet;
    if (!groups.has(groupKey)) groups.set(groupKey, { pallet: pallet, po: spec.po || '', byId: { 1: [], 2: [] } });
    const group = groups.get(groupKey);
    const seen = new Set();
    (spec.entries || []).forEach((entry) => {
      const rowNumber = Number(entry.rowNumber); const record = byRow.get(rowNumber);
      if (!record) throw new Error('找不到第 ' + rowNumber + ' 列資料。');
      const dedupeKey = rowNumber + '|' + entry.cartonStart + '|' + entry.cartonEnd;
      if (seen.has(dedupeKey)) return;
      seen.add(dedupeKey);
      const sourcePallets = parseNumberSpan_(record.pallet, 'C 欄棧板號碼', rowNumber);
      const expandedPallet = Number(pallet);
      if (expandedPallet < sourcePallets.start || expandedPallet > sourcePallets.end) throw new Error('第 ' + rowNumber + ' 列的 C 欄不包含棧板 ' + pallet + '。');
      let start = record.cartonStart; let end = record.cartonEnd;
      if (sourcePallets.isRange) {
        const cartonStart = parseNumberSpan_(record.cartonStart, 'H 欄箱號開始', rowNumber);
        const cartonEnd = parseNumberSpan_(record.cartonEnd, 'I 欄箱號結束', rowNumber);
        if (cartonStart.count !== 1 || cartonEnd.count !== 1 || cartonEnd.start - cartonStart.start + 1 !== sourcePallets.count * 2) {
          throw new Error('第 ' + rowNumber + ' 列 C 欄棧板範圍為 ' + sourcePallets.count + ' 個時，H–I 箱號必須涵蓋兩倍數量的連續箱號。');
        }
        const offset = expandedPallet - sourcePallets.start;
        start = String(cartonStart.start + offset * 2);
        end = String(cartonStart.start + offset * 2 + 1);
        if (String(entry.cartonStart) !== start || String(entry.cartonEnd) !== end) throw new Error('第 ' + rowNumber + ' 列棧板 ' + pallet + ' 的箱號展開資料不一致。');
      }
      const id = normalizedId_(record.palletId);
      if ((id === '1' && String(start == null ? '' : start).trim() === '') || (id === '2' && String(end == null ? '' : end).trim() === '') || (id === '1,2' && (String(start == null ? '' : start).trim() === '' || String(end == null ? '' : end).trim() === ''))) {
        throw new Error('棧板 ' + pallet + ' 的箱號開始／結束欄位未填完整。');
      }
      const grossWeight = Number(record.grossWeight);
      if (String(record.grossWeight == null ? '' : record.grossWeight).trim() === '' || !Number.isFinite(grossWeight)) throw new Error('棧板 ' + pallet + ' 有明細列缺少 N 欄單毛重。');
      const item = { partNumber: record.customerSku, sku: record.sku, description: record.description, quantity: record.quantity, grossWeight: grossWeight };
      if (id === '1') group.byId[1].push(Object.assign({}, item, { cartonNo: start, palletId: 1 }));
      else if (id === '2') group.byId[2].push(Object.assign({}, item, { cartonNo: end, palletId: 2 }));
      else if (id === '1,2') {
        if (sameCarton_(start, end)) throw new Error('棧板 ' + pallet + ' 的 R 欄為 1,2，但 H、I 箱號相同；請在 R 欄改選 1 或 2。');
        group.byId[1].push(Object.assign({}, item, { cartonNo: start, palletId: 1 }));
        group.byId[2].push(Object.assign({}, item, { cartonNo: end, palletId: 2 }));
      } else {
        throw new Error('棧板 ' + pallet + ' 的 R 欄棧板 ID 無效；請輸入 1、2 或 1,2。');
      }
    });
  });

  return Array.from(groups.values()).sort((a, b) => Number(a.pallet) - Number(b.pallet) || String(a.pallet).localeCompare(String(b.pallet))).flatMap((group) => [1, 2].map((id) => ({
    pallet: group.pallet,
    po: group.po,
    palletId: id,
    items: group.byId[id]
  })));
}

function buildSlatPages_(palletGroups, byRow) {
  const idPages = buildPackingPages_(palletGroups, byRow);
  const pages = [];
  for (let i = 0; i < idPages.length; i += 2) {
    const idOne = idPages[i];
    const idTwo = idPages[i + 1];
    if (!idTwo || idOne.pallet !== idTwo.pallet || idOne.po !== idTwo.po) throw new Error('板條明細的 PALLET ID 1、2 配對失敗。');
    pages.push({ pallet: idOne.pallet, po: idOne.po, items: idOne.items.concat(idTwo.items) });
  }
  return pages;
}

function renderSlatPages_(doc, pages, metadata, firstChunk, templateId) {
  const body = doc.getBody();
  const sourceBody = DocumentApp.openById(templateId).getBody();
  const templateElements = [];
  for (let i = 0; i < sourceBody.getNumChildren(); i++) templateElements.push(sourceBody.getChild(i).copy());
  pages.forEach((page, pageIndex) => {
    let firstChild; let endChild;
    if (firstChunk && pageIndex === 0) {
      firstChild = 0; endChild = templateElements.length;
    } else {
      body.appendPageBreak();
      firstChild = body.getNumChildren();
      templateElements.forEach((element) => appendTemplateElement_(body, element));
      endChild = body.getNumChildren();
    }
    expandSlatDetailRows_(body, firstChild, endChild, page.items);
    const tokens = {
      po: page.po, pallet: page.pallet, total_pallets: metadata.totalPallets,
      date: metadata.date, pov: metadata.pov, total_cartons: metadata.totalCartons
    };
    for (let i = firstChild; i < endChild; i++) replaceTokensInElement_(body.getChild(i), tokens);
  });
}

function expandSlatDetailRows_(body, firstChild, endChild, items) {
  let detailTable = null; let detailRowIndex = -1;
  for (let i = firstChild; i < endChild; i++) {
    const child = body.getChild(i);
    if (child.getType() !== DocumentApp.ElementType.TABLE) continue;
    const table = child.asTable();
    for (let rowIndex = 0; rowIndex < table.getNumRows(); rowIndex++) {
      if (tableRowText_(table.getRow(rowIndex)).indexOf('{{carton_no}}') !== -1) { detailTable = table; detailRowIndex = rowIndex; break; }
    }
    if (detailTable) break;
  }
  if (!detailTable) throw new Error('板條文件範本缺少明細列標記 {{carton_no}}。');
  const templateRow = detailTable.getRow(detailRowIndex).copy();
  if (!items.length) { detailTable.removeRow(detailRowIndex); return; }
  let previousPalletId = null;
  items.forEach((item, index) => {
    const row = index === 0 ? detailTable.getRow(detailRowIndex) : detailTable.insertTableRow(detailRowIndex + index, templateRow.copy());
    const firstForId = Number(item.palletId) !== Number(previousPalletId);
    const values = {
      pallet_id: firstForId ? item.palletId : '', carton_no: item.cartonNo,
      part_number: item.partNumber, sku: item.sku, description: item.description,
      quantity: item.quantity, gross_weight: item.grossWeight.toFixed(2)
    };
    for (let c = 0; c < row.getNumCells(); c++) {
      const cell = row.getCell(c);
      for (let p = 0; p < cell.getNumChildren(); p++) {
        const paragraph = cell.getChild(p);
        if (paragraph.getType() !== DocumentApp.ElementType.PARAGRAPH) continue;
        Object.keys(values).forEach((key) => paragraph.asParagraph().replaceText('\\{\\{' + key + '\\}\\}', String(values[key] == null ? '' : values[key])));
      }
    }
    previousPalletId = item.palletId;
  });
}

function renderPackingPages_(doc, pages, metadata, firstChunk) {
  const body = doc.getBody();
  const sourceBody = DocumentApp.openById(CONFIG.TEMPLATE_DOC_ID).getBody();
  const templateElements = [];
  for (let i = 0; i < sourceBody.getNumChildren(); i++) templateElements.push(sourceBody.getChild(i).copy());

  pages.forEach((page, pageIndex) => {
    let firstChild;
    let endChild;
    if (firstChunk && pageIndex === 0) {
      firstChild = 0;
      endChild = templateElements.length;
    } else {
      body.appendPageBreak();
      firstChild = body.getNumChildren();
      templateElements.forEach((element) => appendTemplateElement_(body, element));
      endChild = body.getNumChildren();
    }
    const grossTotal = page.items.reduce((sum, item) => sum + item.grossWeight, 0);
    expandDetailRows_(body, firstChild, endChild, page.items, page.palletId);
    const tokens = {
      po: page.po,
      pallet: page.pallet,
      total_pallets: metadata.totalPallets,
      date: metadata.date,
      pov: metadata.pov,
      total_cartons: metadata.totalCartons,
      gross_total: grossTotal.toFixed(2),
      total_volume: Number(metadata.totalVolume).toFixed(2)
    };
    for (let i = firstChild; i < endChild; i++) replaceTokensInElement_(body.getChild(i), tokens);
  });
}

function appendTemplateElement_(body, element) {
  const type = element.getType();
  if (type === DocumentApp.ElementType.PARAGRAPH) {
    body.appendParagraph(element.asParagraph().copy());
  } else if (type === DocumentApp.ElementType.TABLE) {
    body.appendTable(element.asTable().copy());
  } else if (type === DocumentApp.ElementType.LIST_ITEM) {
    body.appendListItem(element.asListItem().copy());
  } else {
    throw new Error('文件範本含有目前無法複製的元素（' + type + '）。請先移除目錄等特殊元素後再產生。');
  }
}

function replaceTokensInElement_(element, tokens) {
  const type = element.getType();
  if (type === DocumentApp.ElementType.PARAGRAPH) {
    const paragraph = element.asParagraph();
    Object.keys(tokens).forEach((key) => paragraph.replaceText('\\{\\{' + key + '\\}\\}', String(tokens[key] == null ? '' : tokens[key])));
    return;
  }
  if (type === DocumentApp.ElementType.TABLE) {
    const table = element.asTable();
    for (let r = 0; r < table.getNumRows(); r++) {
      const row = table.getRow(r);
      for (let c = 0; c < row.getNumCells(); c++) {
        const cell = row.getCell(c);
        for (let i = 0; i < cell.getNumChildren(); i++) replaceTokensInElement_(cell.getChild(i), tokens);
      }
    }
  }
}

function expandDetailRows_(body, firstChild, endChild, items, palletId) {
  let detailTable = null; let detailRowIndex = -1;
  for (let i = firstChild; i < endChild; i++) {
    const child = body.getChild(i);
    if (child.getType() !== DocumentApp.ElementType.TABLE) continue;
    const table = child.asTable();
    for (let rowIndex = 0; rowIndex < table.getNumRows(); rowIndex++) {
      if (tableRowText_(table.getRow(rowIndex)).indexOf('{{carton_no}}') !== -1) { detailTable = table; detailRowIndex = rowIndex; break; }
    }
    if (detailTable) break;
  }
  if (!detailTable) throw new Error('文件範本缺少明細列標記 {{carton_no}}。請在明細表的一列中加入列印標記。');
  const templateRow = detailTable.getRow(detailRowIndex).copy();
  if (!items.length) { detailTable.removeRow(detailRowIndex); return; }
  items.forEach((item, index) => {
    const row = index === 0 ? detailTable.getRow(detailRowIndex) : detailTable.insertTableRow(detailRowIndex + index, templateRow.copy());
    // The page's PALLET ID belongs only on its first detail row.
    const values = { pallet_id: index === 0 ? palletId : '', carton_no: item.cartonNo, part_number: item.partNumber, sku: item.sku, description: item.description, quantity: item.quantity, gross_weight: item.grossWeight.toFixed(2) };
    for (let c = 0; c < row.getNumCells(); c++) {
      const cell = row.getCell(c);
      for (let p = 0; p < cell.getNumChildren(); p++) {
        const paragraph = cell.getChild(p);
        if (paragraph.getType() !== DocumentApp.ElementType.PARAGRAPH) continue;
        Object.keys(values).forEach((key) => paragraph.asParagraph().replaceText('\\{\\{' + key + '\\}\\}', String(values[key] == null ? '' : values[key])));
      }
    }
  });
}

function tableRowText_(row) {
  let text = '';
  for (let i = 0; i < row.getNumCells(); i++) text += row.getCell(i).getText();
  return text;
}

/** Optional smoke check from the Apps Script editor. */
function testConnection() { return listRecords_().length; }






