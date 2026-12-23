const $ = selector => document.querySelector(selector);
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const fmt = (value, digits = 1) => Number(value).toLocaleString('vi-VN', { minimumFractionDigits: 0, maximumFractionDigits: digits });
const norm = value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').replace(/\s+/g, ' ').trim().toLowerCase();
const models = ['1A', '1B', '2A', '2B', '3A', '3B', 'CHTT'];
const regions = [
  { id: 'nam', label: 'Miền Nam' },
  { id: 'trung', label: 'Miền Trung' },
  { id: 'bac', label: 'Miền Bắc' },
];
const state = { report: null, pr: null, result: null, activeRegion: 'nam', provinceFilter: '', storeSearch: '' };
let reportLoadId = 0;
let prLoadId = 0;

function resetReport() {
  state.report = null;
  state.result = null;
  $('#product-name').value = '';
  $('#product-name').disabled = true;
  $('#product-options').innerHTML = '';
  $('#product-options').hidden = true;
  $('#product-name').setAttribute('aria-expanded', 'false');
  $('#product-count').textContent = 'Chưa có danh sách sản phẩm.';
  models.forEach(model => { $(`[data-model="${model}"]`).nextElementSibling.textContent = '— cửa hàng'; });
  $('#check-pull').disabled = true;
  $('#export-pull').disabled = true;
  $('#results').innerHTML = '<div class="empty-result"><span>▤</span><strong>Chưa có kết quả</strong><p>Chọn sản phẩm và nhập mức chia để kiểm tra từng cửa hàng.</p></div>';
}

function notice(target, text, kind = 'error') {
  $(target).innerHTML = text ? `<div class="notice ${kind}">${esc(text)}</div>` : '';
}

function cell(ws, row, col) {
  return ws[XLSX.utils.encode_cell({ r: row, c: col })]?.v;
}

function storeKey(value) { return norm(value).replace(/[^a-z0-9]/g, ''); }

function prStore(value) {
  const raw = String(value ?? '').trim().replace(/[,;]+$/, '');
  const match = raw.match(/^HS\d{3}\.(\d{1,3})_(.+)$/i);
  return { name: match ? match[2] : raw, number: match ? Number(match[1]) : null };
}

function prCreatedDate(value) {
  let year, month, day;
  if (typeof value === 'number') {
    const parsed = XLSX.SSF.parse_date_code(value);
    if (parsed) ({ y: year, m: month, d: day } = parsed);
  } else {
    const raw = String(value ?? '').trim();
    let match = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:T|\s|$)/);
    if (match) [, year, month, day] = match;
    else {
      match = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s|$)/);
      if (match) [, day, month, year] = match;
    }
  }
  const y = Number(year), m = Number(month), d = Number(day);
  const valid = y >= 1900 && m >= 1 && m <= 12 && d >= 1 && d <= 31 && new Date(Date.UTC(y, m - 1, d)).getUTCDate() === d;
  if (!valid) return null;
  const iso = `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  return { iso, display: `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}/${String(y).padStart(4, '0')}` };
}

function parsePr(buffer, fileName) {
  if (!window.XLSX) throw new Error('Không tải được thư viện đọc Excel. Vui lòng tải lại trang.');
  const workbook = XLSX.read(new Uint8Array(buffer), { type: 'array' });
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  if (!sheet?.['!ref']) throw new Error('File PR không có dữ liệu.');
  const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });
  const headers = rows[0].map(norm);
  const columns = Object.fromEntries(['so chung tu', 'trang thai', 'ngay tao', 'nguoi tao chung tu', 'ten hang', 'so luong', 'dvt'].map(name => [name, headers.indexOf(name)]));
  if (Object.values(columns).some(index => index < 0)) throw new Error('File PR cần các cột “Số chứng từ”, “Trạng thái”, “Ngày tạo”, “Người tạo chứng từ”, “Tên hàng”, “Số lượng”, “ĐVT”.');
  const entries = [];
  rows.slice(1).forEach((row, index) => {
    if (row.every(value => value === '' || value == null)) return;
    const documentId = String(row[columns['so chung tu']] ?? '').trim();
    const store = String(row[columns['nguoi tao chung tu']] ?? '').trim();
    const product = String(row[columns['ten hang']] ?? '').trim();
    const status = String(row[columns['trang thai']] ?? '').trim().toUpperCase();
    if (!documentId || !store || !product || !status) throw new Error(`Dòng ${index + 2} trong file PR thiếu số chứng từ, cửa hàng, tên hàng hoặc trạng thái.`);
    const quantity = Number(row[columns['so luong']]);
    const unit = String(row[columns.dvt] ?? '').trim();
    if (!unit || row[columns['so luong']] === '' || !Number.isFinite(quantity) || quantity < 0) throw new Error(`Dòng ${index + 2} trong file PR thiếu hoặc sai Số lượng/ĐVT.`);
    const created = prCreatedDate(row[columns['ngay tao']]);
    if (!created) throw new Error(`Dòng ${index + 2} trong file PR có Ngày tạo không hợp lệ.`);
    entries.push({ documentId, store, product, status, quantity, unit, created });
  });
  if (!entries.length) throw new Error('File PR không có dòng đề nghị hợp lệ.');
  return { fileName, entries };
}

function prProductMatches(selected, item) {
  const group = norm(selected);
  const name = norm(item);
  // PR lines describe Xingfa profiles as “Nhôm thanh ... Xingfa”, rather
  // than using the inventory section's “Nhôm Xingfa” word order.
  if (group === 'nhom xingfa') {
    return name.startsWith('nhom ') && /\bxingfa\b/.test(name);
  }
  return name === group || name.startsWith(`${group} `);
}

function matchPr(report, pr, product) {
  if (!pr) return { byStore: new Map(), unmatched: new Set(), productRows: 0 };
  const byName = new Map();
  report.stores.forEach(store => {
    const key = storeKey(store.name);
    if (!byName.has(key)) byName.set(key, []);
    byName.get(key).push(store);
  });
  const byStore = new Map();
  const unmatched = new Set();
  let productRows = 0;
  pr.entries.forEach(entry => {
    if (!prProductMatches(product.name, entry.product)) return;
    productRows++;
    const parsed = prStore(entry.store);
    let candidates = byName.get(storeKey(parsed.name)) || [];
    if (parsed.number !== null) candidates = candidates.filter(store => Number(String(store.id).match(/\.(\d+)$/)?.[1]) === parsed.number);
    if (candidates.length !== 1) { unmatched.add(entry.store); return; }
    const id = candidates[0].id;
    if (!byStore.has(id)) byStore.set(id, { documents: new Set(), kg: 0, unconverted: 0, latestDate: null });
    const matched = byStore.get(id);
    matched.documents.add(entry.documentId);
    if (norm(entry.unit) === 'kg') matched.kg += entry.quantity;
    else matched.unconverted++;
    if (entry.created && (!matched.latestDate || entry.created.iso > matched.latestDate.iso)) matched.latestDate = entry.created;
  });
  return { byStore, unmatched, productRows };
}

function invalidateResult() {
  if (!state.result) return;
  state.result = null;
  $('#export-pull').disabled = true;
  $('#results').innerHTML = '<div class="empty-result"><strong>Đã thay đổi đầu vào</strong><p>Bấm “Kiểm tra tiến độ” để cập nhật kết quả.</p></div>';
}

function mergePrFiles(files) {
  const documents = new Map();
  let replacedDocuments = 0;
  for (const file of files) {
    const inFile = new Map();
    for (const entry of file.entries) {
      const store = prStore(entry.store);
      const key = JSON.stringify([entry.documentId, storeKey(store.name), store.number]);
      if (!inFile.has(key)) inFile.set(key, []);
      inFile.get(key).push(entry);
    }
    for (const [key, entries] of inFile) {
      if (documents.has(key)) replacedDocuments++;
      documents.set(key, entries);
    }
  }
  return { files, fileName: files.map(file => file.fileName).join(' · '), entries: [...documents.values()].flat(), replacedDocuments };
}

function renderPrSource() {
  const files = state.pr?.files || (state.pr ? [state.pr] : []);
  $('#pr-status').textContent = state.pr
    ? `${files.length} file · ${fmt(state.pr.entries.length, 0)} dòng PR${state.pr.replacedDocuments ? ` · ${fmt(state.pr.replacedDocuments, 0)} lượt PR trùng đã dùng file thêm sau` : ''}`
    : 'Chưa chọn file PR. Bạn vẫn có thể kiểm tra tồn kho như bình thường.';
  $('#clear-pr').hidden = !state.pr;
  $('#pr-files').innerHTML = files.map((file, index) => `<li><span>${esc(file.fileName)}<small>${fmt(file.entries.length, 0)} dòng trong file</small></span><button type="button" class="btn ghost" data-remove-pr="${index}" aria-label="${esc(`Gỡ file ${file.fileName}`)}">Gỡ</button></li>`).join('');
}

function removePrFile(index) {
  if (!state.pr?.files || !Number.isInteger(index) || index < 0 || index >= state.pr.files.length) return;
  ++prLoadId;
  const files = state.pr.files.filter((_, fileIndex) => fileIndex !== index);
  state.pr = files.length ? mergePrFiles(files) : null;
  renderPrSource();
  notice('#pr-warning', '');
  invalidateResult();
}

function clearPrFiles() {
  ++prLoadId;
  state.pr = null;
  renderPrSource();
  notice('#pr-warning', '');
  invalidateResult();
}

async function uploadPr(selection) {
  const files = Array.from(selection || []);
  if (!files.length) return;
  const loadId = ++prLoadId;
  $('#pr-status').textContent = `Đang đọc ${files.length} file PR…`;
  try {
    const parsed = [];
    for (const file of files) {
      try { parsed.push(parsePr(await file.arrayBuffer(), file.name)); }
      catch (error) { throw new Error(`${file.name}: ${error.message}`); }
      if (loadId !== prLoadId) return;
    }
    if (loadId !== prLoadId) return;
    const previous = state.pr?.files || (state.pr ? [state.pr] : []);
    state.pr = mergePrFiles([...previous, ...parsed]);
    renderPrSource();
    notice('#pr-warning', '');
    invalidateResult();
  } catch (error) {
    if (loadId !== prLoadId) return;
    renderPrSource();
    notice('#pr-warning', `Chưa thêm các file vừa chọn; dữ liệu PR trước đó được giữ nguyên. ${error.message}`);
  }
}

function regionId(value) {
  const label = norm(value);
  if (label === 'nam' || label === 'mien nam') return 'nam';
  if (label === 'trung' || label === 'mien trung') return 'trung';
  if (label === 'bac' || label === 'mien bac') return 'bac';
  return null;
}

function parseReport(buffer, fileName) {
  if (!window.XLSX) throw new Error('Không tải được thư viện đọc Excel. Vui lòng tải lại trang.');
  const workbook = XLSX.read(new Uint8Array(buffer), { type: 'array' });
  const sheetName = workbook.SheetNames.find(name => norm(name) === 'chi tiet cua hang');
  if (!sheetName) throw new Error(`File “${fileName}” không có sheet “Chi tiết Cửa hàng”. Hãy nhập báo cáo có dữ liệu từng cửa hàng.`);
  const ws = workbook.Sheets[sheetName];
  if (!ws?.['!ref']) throw new Error('Sheet “Chi tiết Cửa hàng” không có dữ liệu.');
  const range = XLSX.utils.decode_range(ws['!ref']);
  let stockStart = -1;
  let date = '';
  for (let col = range.s.c; col <= range.e.c; col++) {
    const header = String(cell(ws, 0, col) ?? '');
    if (norm(header).startsWith('ton kho')) {
      stockStart = col;
      const match = header.match(/\b(\d{1,2}\/\d{1,2}\/\d{4})\b/);
      date = match?.[1] || '';
      break;
    }
  }
  if (stockStart < 0) throw new Error('Không tìm thấy phần “TỒN KHO” trong sheet “Chi tiết Cửa hàng”.');
  const products = [];
  const names = new Set();
  // The report can add product columns between periods. The next section in row 1
  // marks the end of stock data; spreadsheet column letters are not stable.
  let stockEnd = range.e.c;
  for (let col = stockStart + 1; col <= range.e.c; col++) {
    if (cell(ws, 0, col) != null && String(cell(ws, 0, col)).trim()) {
      stockEnd = col - 1;
      break;
    }
  }
  for (let col = stockStart; col <= stockEnd; col++) {
    const header = cell(ws, 3, col) || cell(ws, 2, col);
    const name = typeof header === 'string' ? header.trim().replace(/\s+/g, ' ') : '';
    if (!name) continue;
    if (names.has(norm(name))) throw new Error(`Tên sản phẩm “${name}” xuất hiện nhiều lần trong phần tồn kho; cần xác định cột trước khi tính.`);
    names.add(norm(name));
    products.push({ name, col });
  }
  if (!products.length) throw new Error('Không tìm thấy sản phẩm trong phần tồn kho.');
  const stores = [];
  const seen = new Set();
  const invalid = [];
  for (let row = 4; row <= range.e.r; row++) {
    const id = String(cell(ws, row, 0) ?? '').trim();
    if (!id) continue;
    const model = String(cell(ws, row, 5) ?? '').trim().toUpperCase();
    const region = regionId(cell(ws, row, 2));
    if (!models.includes(model) || !region) { invalid.push(`${id} (dòng ${row + 1})`); continue; }
    if (seen.has(id)) throw new Error(`Mã cửa hàng “${id}” bị lặp trong báo cáo.`);
    seen.add(id);
    stores.push({ id, oldId: String(cell(ws, row, 1) ?? '').trim(), region, province: String(cell(ws, row, 3) ?? '').trim(), name: String(cell(ws, row, 4) ?? '').trim(), model, row });
  }
  if (invalid.length) throw new Error(`Có ${invalid.length} dòng cửa hàng thiếu miền hoặc mô hình hợp lệ: ${invalid.slice(0, 5).join(', ')}.`);
  if (!stores.length) throw new Error('Không tìm thấy cửa hàng hợp lệ trong sheet.');
  return { ws, sheetName, fileName, date, products, stores };
}

function setReport(report) {
  state.report = report;
  state.result = null;
  $('#source-status').textContent = `${report.fileName} · Tồn kho đến ${report.date || 'ngày chưa xác định'} · ${fmt(report.stores.length, 0)} cửa hàng · ${report.products.length} sản phẩm`;
  $('#product-options').innerHTML = '';
  $('#product-name').disabled = false;
  $('#product-name').value = '';
  $('#product-count').textContent = `Chọn trong ${report.products.length} sản phẩm của phần TỒN KHO.`;
  $('#check-pull').disabled = false;
  $('#export-pull').disabled = true;
  models.forEach(model => {
    $(`[data-model="${model}"]`).nextElementSibling.textContent = `${report.stores.filter(store => store.model === model).length} cửa hàng`;
  });
  notice('#source-warning', '');
  notice('#input-warning', '');
  $('#results').innerHTML = '<div class="empty-result"><span>▤</span><strong>Đã sẵn sàng</strong><p>Chọn sản phẩm và nhập mức chia để kiểm tra từng cửa hàng.</p></div>';
}

function showProductOptions() {
  const input = $('#product-name');
  const list = $('#product-options');
  if (!state.report || input.disabled) return;
  const query = norm(input.value);
  const matches = state.report.products.filter(product => norm(product.name).includes(query));
  list.innerHTML = matches.length
    ? matches.map(product => `<button type="button" role="option" data-product="${esc(product.name)}">${esc(product.name)}<small>${XLSX.utils.encode_col(product.col)}</small></button>`).join('')
    : '<div class="no-product">Không có sản phẩm khớp tên.</div>';
  list.hidden = false;
  input.setAttribute('aria-expanded', 'true');
}

function hideProductOptions() {
  $('#product-options').hidden = true;
  $('#product-name').setAttribute('aria-expanded', 'false');
}

async function useSavedReport() {
  const loadId = ++reportLoadId;
  resetReport();
  $('#source-status').textContent = 'Đang đọc file đã nhập ở công cụ định mức…';
  try {
    const saved = await ReportStore.load();
    if (loadId !== reportLoadId) return;
    if (!saved) {
      $('#source-status').textContent = 'Chưa có file báo cáo dùng chung.';
      notice('#source-warning', 'Hãy nhập báo cáo tại công cụ tồn kho theo định mức, hoặc chọn file Excel tại đây.');
      return;
    }
    setReport(parseReport(saved.data, saved.fileName));
  } catch (error) {
    if (loadId !== reportLoadId) return;
    state.report = null;
    $('#source-status').textContent = 'Chưa đọc được báo cáo.';
    notice('#source-warning', error.message);
  }
}

async function uploadReport(file) {
  if (!file) return;
  const loadId = ++reportLoadId;
  resetReport();
  $('#source-status').textContent = `Đang đọc ${file.name}…`;
  try {
    const data = await file.arrayBuffer();
    if (loadId !== reportLoadId) return;
    const parsed = parseReport(data, file.name);
    setReport(parsed);
    try { await ReportStore.save(data, file, [parsed.sheetName]); }
    catch (error) { if (loadId === reportLoadId) notice('#source-warning', `Đã đọc file nhưng không lưu được để dùng lại: ${error.message}`, 'warn'); }
  } catch (error) {
    if (loadId !== reportLoadId) return;
    $('#source-status').textContent = 'Không thể dùng file vừa chọn.';
    notice('#source-warning', error.message);
  }
}

function selectedProduct() {
  const name = norm($('#product-name').value);
  const matches = state.report.products.filter(product => norm(product.name) === name);
  if (matches.length !== 1) throw new Error('Hãy chọn đúng một tên sản phẩm từ danh sách.');
  return matches[0];
}

function rulesFromForm() {
  const rules = {};
  for (const model of models) {
    const input = $(`[data-model="${model}"]`);
    if (input.value === '') continue;
    const value = Number(input.value);
    if (!Number.isFinite(value) || value < 0 || !input.checkValidity()) throw new Error(`Mức chia ${model} phải là số không âm.`);
    if (value > 0) rules[model] = value;
  }
  if (!Object.keys(rules).length) throw new Error('Hãy nhập mức chia lớn hơn 0 cho ít nhất một mô hình.');
  return rules;
}

function summarize(rows) {
  const summary = { stores: rows.length, reached: 0, target: 0, stock: 0, covered: 0, remaining: 0, prKg: 0, prUnconverted: 0 };
  rows.forEach(row => {
    summary.reached += Number(row.stock >= row.target);
    summary.target += row.target;
    summary.stock += row.stock;
    summary.covered += Math.min(row.stock, row.target);
    summary.remaining += row.remaining;
    summary.prKg += row.prKg || 0;
    summary.prUnconverted += row.prUnconverted || 0;
  });
  summary.progress = summary.target ? summary.covered / summary.target : 0;
  return summary;
}

function calculate() {
  if (!state.report) throw new Error('Chưa có báo cáo hợp lệ.');
  const product = selectedProduct();
  const rules = rulesFromForm();
  const prMatches = matchPr(state.report, state.pr, product);
  const rows = [];
  for (const store of state.report.stores) {
    const target = rules[store.model];
    if (!target) continue;
    const raw = cell(state.report.ws, store.row, product.col);
    if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 0) throw new Error(`Tồn kho ${product.name} tại ${store.id} (dòng ${store.row + 1}) không phải số không âm; chưa thể tính.`);
    const pr = prMatches.byStore.get(store.id);
    rows.push({ ...store, target, stock: raw, remaining: Math.max(target - raw, 0), progress: Math.min(raw / target, 1), prDocuments: [...(pr?.documents || [])], prKg: pr?.kg || 0, prUnconverted: pr?.unconverted || 0, prDate: pr?.latestDate?.display || '' });
  }
  if (!rows.length) throw new Error('Không có cửa hàng nào thuộc mô hình đã nhập mức chia.');
  const byRegion = Object.fromEntries(regions.map(region => [region.id, rows.filter(row => row.region === region.id)]));
  return { product, rules, rows, byRegion, total: summarize(rows), prMatches };
}

function metric(label, value) { return `<div class="metric"><span>${label}</span><strong>${value}</strong></div>`; }

function filteredRows(rows, province = state.provinceFilter, search = state.storeSearch) {
  const query = norm(search);
  return rows.filter(row => (!province || norm(row.province) === norm(province)) && (!query || norm(row.name).includes(query)));
}

function renderRegionDetail() {
  if (!state.result) return;
  const rows = filteredRows(state.result.byRegion[state.activeRegion]);
  $('#region-detail').innerHTML = renderRegion(regions.find(region => region.id === state.activeRegion), rows);
  $('#filter-count').textContent = `Đang xem ${fmt(rows.length, 0)} / ${fmt(state.result.byRegion[state.activeRegion].length, 0)} cửa hàng`;
  $('#clear-pull-filters').disabled = !state.provinceFilter && !state.storeSearch;
}

function renderRegion(region, rows) {
  const sum = summarize(rows);
  const provinces = new Map();
  rows.forEach(row => {
    const key = norm(row.province);
    if (!provinces.has(key)) provinces.set(key, { name: row.province || 'Chưa rõ tỉnh', rows: [] });
    provinces.get(key).rows.push(row);
  });
  const detailRows = [...provinces.values()].map(province => {
    const subtotal = summarize(province.rows);
    return `<tr class="province-total"><th scope="rowgroup">${esc(province.name)}<small>${subtotal.reached}/${subtotal.stores} CH đạt mức</small></th><td>${subtotal.stores} cửa hàng</td><td>—</td><td class="numeric">${fmt(subtotal.target)}</td><td class="numeric">${fmt(subtotal.stock)}</td><td class="numeric">${fmt(subtotal.remaining)}</td><td>—</td><td>—</td><td class="numeric">${state.pr ? fmt(subtotal.prKg) : '—'}${subtotal.prUnconverted ? `<small>${subtotal.prUnconverted} dòng chưa quy đổi</small>` : ''}</td><td>—</td></tr>
      ${province.rows.map(row => `<tr class="store-row"><td>${esc(row.province || '—')}</td><td class="store-name"><strong>${esc(row.name)}</strong><small>${esc(row.id)}</small></td><td><span class="model-badge">${esc(row.model)}</span></td><td class="numeric">${fmt(row.target)}</td><td class="numeric ${row.stock === 0 ? 'pull-zero' : ''}">${row.stock === 0 ? '—' : fmt(row.stock)}</td><td class="numeric"><span class="pull-remaining ${row.remaining ? 'needs-pull' : 'pull-complete'}">${row.remaining ? fmt(row.remaining) : '✓ Đã đạt'}</span></td><td>${state.pr ? `<span class="pr-badge ${row.prDocuments.length ? 'pr-sent' : 'pr-unsent'}" ${row.prDocuments.length ? `title="${esc(`PR: ${row.prDocuments.join(', ')}`)}"` : ''}>${row.prDocuments.length ? 'Đã gửi' : 'Chưa gửi'}</span>` : '<span class="pr-unavailable">—</span>'}</td><td class="pr-documents">${state.pr && row.prDocuments.length ? `<ul class="pr-document-list" aria-label="Số PR đúng sản phẩm">${row.prDocuments.map(id => `<li>${esc(id)}</li>`).join('')}</ul>` : '—'}</td><td class="numeric">${state.pr ? fmt(row.prKg) : '—'}${row.prUnconverted ? `<small>${row.prUnconverted} dòng chưa quy đổi</small>` : ''}</td><td>${esc(row.prDate || '—')}</td></tr>`).join('')}`;
  }).join('');
  return `<section class="panel region-block"><div class="region-top"><div><h2>${region.label}</h2><p>${sum.stores} cửa hàng · ${sum.reached} đã đạt mức · ${provinces.size} tỉnh</p></div><strong>${fmt(sum.progress * 100)}% mức phủ</strong></div>
    <div class="region-figures"><span>Mức cần có <strong>${fmt(sum.target)} kg</strong></span><span>Tồn hiện tại <strong>${fmt(sum.stock)} kg</strong></span><span>Còn cần kéo <strong>${fmt(sum.remaining)} kg</strong></span></div>
    <div class="progress-track"><div class="progress-fill" style="width:${(sum.progress * 100).toFixed(2)}%"></div></div>
    <p class="region-note">Mỗi dòng vàng nhạt là tổng của một tỉnh. Cột “Còn cần kéo” cộng phần thiếu của từng cửa hàng. Khối lượng PR chỉ cộng dòng có ĐVT KG; các đơn vị khác ghi chưa quy đổi. Cột “Số PR” liệt kê đầy đủ các chứng từ đúng sản phẩm đang chọn, mỗi mã một lần. Ngày gửi PR là Ngày tạo mới nhất khi cửa hàng có nhiều PR.</p>
    <div class="table-wrap pull-table-wrap"><table class="pull-detail-table"><thead><tr><th scope="col">Tỉnh</th><th scope="col">Tên cửa hàng</th><th scope="col">Mô hình</th><th scope="col" class="numeric">Mức cần có <small>kg / CH</small></th><th scope="col" class="numeric">Tồn hiện tại <small>kg</small></th><th scope="col" class="numeric">Còn cần kéo <small>kg</small></th><th scope="col">Trạng thái PR</th><th scope="col">Số PR <small>Đúng sản phẩm đang chọn</small></th><th scope="col" class="numeric">Khối lượng PR <small>kg</small></th><th scope="col">Ngày gửi PR</th></tr></thead><tbody>${detailRows || '<tr><td colspan="10">Không có cửa hàng khớp bộ lọc.</td></tr>'}</tbody></table></div></section>`;
}

function renderResult(result) {
  const { total, product, rules } = result;
  const unmatched = [...result.prMatches.unmatched];
  const prNote = state.pr ? `<p class="region-note">File PR: ${esc(state.pr.fileName)} · ${result.rows.filter(row => row.prDocuments.length).length}/${result.rows.length} cửa hàng áp dụng đã gửi PR${result.prMatches.productRows ? '' : ' · Không có dòng PR cho sản phẩm đã chọn'}.</p>${unmatched.length ? `<details class="pr-unmatched"><summary>${unmatched.length} cửa hàng trong file PR không khớp tên và số cửa hàng trong báo cáo, chưa được tính</summary><p>${unmatched.map(esc).join(' · ')}</p></details>` : ''}` : '<p class="region-note">Chưa nhập file PR; trạng thái PR chưa được xác định.</p>';
  const tabs = regions.map(region => {
    const sum = summarize(result.byRegion[region.id]);
    return `<button type="button" class="region-tab${state.activeRegion === region.id ? ' active' : ''}" data-region-tab="${region.id}" aria-pressed="${state.activeRegion === region.id}"><strong>${region.label}</strong><span>${sum.reached}/${sum.stores} cửa hàng đạt</span><small>Còn cần kéo ${fmt(sum.remaining)} kg</small></button>`;
  }).join('');
  $('#results').innerHTML = `<section class="panel"><div class="summary-head"><div><div class="eyebrow">KẾT QUẢ TOÀN QUỐC</div><h2>${esc(product.name)}</h2><p>Tồn kho đến ${esc(state.report.date || 'ngày chưa xác định')} · ${esc(state.report.fileName)} · ${Object.keys(rules).length} mô hình áp dụng</p></div><strong>${fmt(total.progress * 100)}% mức phủ</strong></div>
    <div class="metric-grid">${metric('Cửa hàng áp dụng', fmt(total.stores, 0))}${metric('Đã đạt mức', `${total.reached}/${total.stores}`)}${metric('Đã kéo (tồn hiện tại)', `${fmt(total.stock)} kg`)}${metric('Còn cần kéo', `${fmt(total.remaining)} kg`)}</div><p class="region-note">Tồn hiện tại được tính là đã kéo. Mức phủ dựa trên từng cửa hàng; phần vượt ở cửa hàng khác không bù phần thiếu.</p>${prNote}</section>
    <div class="region-tabs" role="group" aria-label="Chọn miền để xem chi tiết">${tabs}</div>
    <div class="panel pull-filters" role="search" aria-label="Lọc cửa hàng trong ${esc(regions.find(region => region.id === state.activeRegion).label)}"><strong class="filter-heading">Lọc danh sách cửa hàng</strong><div class="filter-controls"><div class="field"><label for="pull-province">Tỉnh</label><select id="pull-province"><option value="">Tất cả tỉnh trong miền</option>${[...new Set(result.byRegion[state.activeRegion].map(row => row.province))].sort((a, b) => a.localeCompare(b, 'vi')).map(name => `<option value="${esc(name)}"${state.provinceFilter === name ? ' selected' : ''}>${esc(name)}</option>`).join('')}</select></div><div class="field"><label for="pull-store-search">Tên cửa hàng</label><input id="pull-store-search" type="search" value="${esc(state.storeSearch)}" placeholder="Tìm tên cửa hàng…" autocomplete="off"></div><button type="button" id="clear-pull-filters" class="btn ghost" ${!state.provinceFilter && !state.storeSearch ? 'disabled' : ''}>Xóa lọc</button><span id="filter-count" class="filter-count"></span></div></div>
    <div id="region-detail"></div>`;
  renderRegionDetail();
  $('#export-pull').disabled = false;
}

function exportExcel() {
  const result = state.result;
  if (!result) return;
  const book = XLSX.utils.book_new();
  const total = result.total;
  const summaryRows = [
    ['KIỂM TRA KÉO HÀNG · HOA SEN HOME'],
    ['Báo cáo', state.report.fileName], ['Tồn kho đến ngày', state.report.date || 'Không xác định'], ['Sản phẩm', result.product.name], ['File PR', state.pr?.fileName || 'Chưa nhập'],
    [], ['Mô hình', 'Mức chia (kg/CH)', 'Số cửa hàng'],
    ...models.map(model => [model, result.rules[model] ?? '', state.report.stores.filter(store => store.model === model).length]),
    [], ['Miền', 'Số cửa hàng', 'Đã đạt mức', 'Mức cần có (kg)', 'Đã kéo / tồn hiện tại (kg)', 'Còn cần kéo (kg)', 'Mức phủ', 'Khối lượng PR (kg)', 'Dòng PR chưa quy đổi'],
    ...regions.map(region => { const s = summarize(result.byRegion[region.id]); return [region.label, s.stores, s.reached, s.target, s.stock, s.remaining, s.progress, state.pr ? s.prKg : '', s.prUnconverted]; }),
    ['Toàn quốc', total.stores, total.reached, total.target, total.stock, total.remaining, total.progress, state.pr ? total.prKg : '', total.prUnconverted],
    [], ['Ghi chú', 'Tồn hiện tại được tính là đã kéo. Mức phủ theo từng cửa hàng; tồn vượt ở nơi khác không bù phần thiếu.'],
    ['Quy tắc PR', 'Có bất kỳ chứng từ PR nào cho nhóm sản phẩm và cửa hàng khớp thì ghi Đã gửi, kể cả REJECTED hoặc INCOMPLETE.'],
    ['Khối lượng PR', 'Chỉ cộng Số lượng khi ĐVT là KG. Dòng đơn vị khác được ghi chưa quy đổi; không cộng vào kg.'],
    ['Ngày gửi PR', 'Dùng Ngày tạo trong file PR; khi cửa hàng có nhiều PR thì hiển thị ngày mới nhất.'],
    ['CH trong PR chưa ghép được', result.prMatches.unmatched.size],
  ];
  const summarySheet = XLSX.utils.aoa_to_sheet(summaryRows);
  summarySheet['!cols'] = [{ wch: 26 }, { wch: 36 }, { wch: 18 }, { wch: 20 }, { wch: 22 }, { wch: 24 }, { wch: 18 }, { wch: 21 }, { wch: 21 }];
  for (let row = 17; row <= 20; row++) if (summarySheet[`G${row}`]) summarySheet[`G${row}`].z = '0.0%';
  XLSX.utils.book_append_sheet(book, summarySheet, 'Tổng hợp');
  for (const region of regions) {
    const rows = result.byRegion[region.id];
    const detail = [['Mã CH', 'Mã CH cũ', 'Tỉnh', 'Cửa hàng', 'Mô hình', 'Đã kéo / tồn hiện tại (kg)', 'Mức chia (kg/CH)', 'Còn cần kéo (kg)', 'Mức phủ', 'Trạng thái', 'Trạng thái PR', 'Khối lượng PR (kg)', 'Dòng PR chưa quy đổi', 'Ngày gửi PR', 'Số PR'],
      ...rows.map(row => [row.id, row.oldId, row.province, row.name, row.model, row.stock, row.target, row.remaining, row.progress, row.remaining ? 'Còn cần kéo' : row.stock > row.target ? 'Vượt mức' : 'Đã đạt', state.pr ? row.prDocuments.length ? 'Đã gửi' : 'Chưa gửi' : 'Chưa nhập file PR', state.pr ? row.prKg : '', row.prUnconverted, row.prDate, state.pr ? row.prDocuments.join(', ') : ''])];
    const sheet = XLSX.utils.aoa_to_sheet(detail);
    sheet['!cols'] = [{ wch: 14 }, { wch: 13 }, { wch: 23 }, { wch: 28 }, { wch: 12 }, { wch: 21 }, { wch: 20 }, { wch: 25 }, { wch: 17 }, { wch: 18 }, { wch: 17 }, { wch: 21 }, { wch: 21 }, { wch: 16 }, { wch: 55 }];
    sheet['!autofilter'] = { ref: `A1:O${detail.length}` };
    for (let row = 2; row <= detail.length; row++) {
      for (const col of ['F', 'G', 'H', 'L']) if (sheet[`${col}${row}`]) sheet[`${col}${row}`].z = '#,##0.###';
      if (sheet[`I${row}`]) sheet[`I${row}`].z = '0.0%';
    }
    XLSX.utils.book_append_sheet(book, sheet, region.label);
  }
  const stamp = (state.report.date || new Date().toLocaleDateString('vi-VN')).replaceAll('/', '-');
  XLSX.writeFile(book, `kiem_tra_keo_hang_${stamp}.xlsx`);
}

$('#rules-grid').innerHTML = models.map(model => `<div class="rule-card"><label for="rule-${model}">${model}</label><input id="rule-${model}" type="number" min="0" step="any" inputmode="decimal" placeholder="—" data-model="${model}"><small>— cửa hàng</small></div>`).join('');
$('#reload-report').addEventListener('click', useSavedReport);
$('#report-file').addEventListener('change', event => { uploadReport(event.target.files[0]); event.target.value = ''; });
$('#pr-file').addEventListener('change', event => { uploadPr(event.target.files); event.target.value = ''; });
$('#clear-pr').addEventListener('click', clearPrFiles);
$('#pr-files').addEventListener('click', event => {
  const button = event.target.closest('[data-remove-pr]');
  if (button) removePrFile(Number(button.dataset.removePr));
});
$('#product-name').addEventListener('focus', showProductOptions);
$('#product-name').addEventListener('input', showProductOptions);
$('#product-name').addEventListener('keydown', event => {
  if (event.key === 'Escape') hideProductOptions();
  if (event.key === 'Enter' && !$('#product-options').hidden) {
    const first = $('#product-options [data-product]');
    if (first) { event.preventDefault(); first.click(); }
  }
});
$('#product-options').addEventListener('click', event => {
  const option = event.target.closest('[data-product]');
  if (!option) return;
  $('#product-name').value = option.dataset.product;
  $('#product-name').dispatchEvent(new Event('input', { bubbles: true }));
  hideProductOptions();
});
document.addEventListener('click', event => {
  if (!event.target.closest('.product-field')) hideProductOptions();
});
$('#check-pull').addEventListener('click', () => {
  try { const result = calculate(); state.result = result; state.activeRegion = 'nam'; state.provinceFilter = ''; state.storeSearch = ''; notice('#input-warning', ''); renderResult(result); }
  catch (error) { state.result = null; $('#export-pull').disabled = true; notice('#input-warning', error.message); }
});
$('#export-pull').addEventListener('click', () => {
  try { exportExcel(); notice('#input-warning', ''); }
  catch (error) { notice('#input-warning', `Không tạo được file Excel: ${error.message}`); }
});
$('#results').addEventListener('click', event => {
  const tab = event.target.closest('[data-region-tab]');
  if (!tab || !state.result) return;
  state.activeRegion = tab.dataset.regionTab;
  state.provinceFilter = '';
  renderResult(state.result);
  $(`[data-region-tab="${state.activeRegion}"]`).focus();
});
$('#results').addEventListener('change', event => {
  if (event.target.id !== 'pull-province') return;
  state.provinceFilter = event.target.value;
  renderRegionDetail();
});
$('#results').addEventListener('input', event => {
  if (event.target.id !== 'pull-store-search') return;
  state.storeSearch = event.target.value;
  renderRegionDetail();
});
$('#results').addEventListener('click', event => {
  if (event.target.id !== 'clear-pull-filters') return;
  state.provinceFilter = '';
  state.storeSearch = '';
  $('#pull-province').value = '';
  $('#pull-store-search').value = '';
  event.target.disabled = true;
  renderRegionDetail();
});
document.querySelectorAll('#product-name,#rules-grid input').forEach(input => input.addEventListener('input', () => {
  invalidateResult();
}));
useSavedReport();
