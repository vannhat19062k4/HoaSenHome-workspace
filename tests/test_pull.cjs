const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const context = { console, Uint8Array, ArrayBuffer, Buffer, Date };
vm.createContext(context);
vm.runInContext(fs.readFileSync(path.join(root, 'inventory/xlsx.full.min.js'), 'utf8'), context);
const XLSX = context.XLSX;
assert.ok(XLSX);

const fields = { '#product-name': { value: 'Lưới trát tường' } };
for (const model of ['1A', '1B', '2A', '2B', '3A', '3B', 'CHTT']) {
  fields[`[data-model="${model}"]`] = { value: '', checkValidity: () => true };
}
fields['[data-model="1A"]'].value = '20';
fields['[data-model="CHTT"]'].value = '50';
context.window = { XLSX };
context.document = { querySelector: selector => fields[selector] };
const app = fs.readFileSync(path.join(root, 'pull/pull.js'), 'utf8').split("$('#rules-grid').innerHTML")[0];
vm.runInContext(`${app}\nthis.testApi = { parseReport, parsePr, matchPr, calculate, exportExcel, renderRegion, filteredRows, mergePrFiles, uploadPr, removePrFile, clearPrFiles, state };`, context);
const { parseReport, parsePr, matchPr, calculate, exportExcel, renderRegion, filteredRows, mergePrFiles, uploadPr, removePrFile, clearPrFiles, state } = context.testApi;

const grid = Array.from({ length: 8 }, () => Array(157));
grid[0][93] = 'TỒN KHO 24/09/2026';
grid[3][143] = 'Lưới trát tường';
grid[3][156] = 'Cục kê bê tông';
grid[4][0] = 'NAM.01'; grid[4][2] = 'Nam'; grid[4][3] = 'An Giang'; grid[4][4] = 'Cửa hàng Nam'; grid[4][5] = '1A'; grid[4][143] = 10; grid[4][156] = 0;
grid[5][0] = 'TRUNG.01'; grid[5][2] = 'Trung'; grid[5][3] = 'Quảng Nam'; grid[5][4] = 'Cửa hàng Trung'; grid[5][5] = 'CHTT'; grid[5][143] = 60; grid[5][156] = 0;
grid[6][0] = 'BAC.01'; grid[6][2] = 'Bắc'; grid[6][3] = 'Hà Nội'; grid[6][4] = 'Cửa hàng Bắc'; grid[6][5] = 'CHTT'; grid[6][143] = 0; grid[6][156] = 0;
grid[7][4] = 'Dòng tổng hợp'; grid[7][143] = 999;
const book = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(grid), 'Chi tiết Cửa hàng');
const data = XLSX.write(book, { type: 'buffer', bookType: 'xlsx' });
state.report = parseReport(data, 'fixture.xlsx');
assert.equal(state.report.date, '24/09/2026');
assert.equal(state.report.stores.length, 3);
assert.deepEqual(Array.from(state.report.products, product => product.name), ['Lưới trát tường', 'Cục kê bê tông']);
const shiftedGrid = grid.map(row => {
  const shifted = Array(162);
  row.forEach((value, col) => {
    if (value !== undefined) shifted[col >= 93 ? col + 1 : col] = value;
  });
  return shifted;
});
shiftedGrid[0][160] = 9; // The next report section starts after the stock products.
shiftedGrid[3][158] = 'Sản phẩm mới';
shiftedGrid[4][158] = 7;
const shiftedBook = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(shiftedBook, XLSX.utils.aoa_to_sheet(shiftedGrid), 'Chi tiết Cửa hàng');
const shiftedReport = parseReport(XLSX.write(shiftedBook, { type: 'buffer', bookType: 'xlsx' }), 'shifted.xlsx');
assert.deepEqual(Array.from(shiftedReport.products, product => product.name), ['Lưới trát tường', 'Cục kê bê tông', 'Sản phẩm mới']);
assert.equal(shiftedReport.products[1].col, 157);
assert.equal(shiftedReport.products[2].col, 158);
state.result = calculate();
assert.equal(state.result.total.target, 120);
assert.equal(state.result.total.remaining, 60);
assert.equal(state.result.total.reached, 1);
assert.equal(state.result.byRegion.nam[0].remaining, 10);
assert.equal(state.result.byRegion.trung[0].remaining, 0);
assert.equal(state.result.byRegion.bac[0].remaining, 50);

let exported;
XLSX.writeFile = output => { exported = output; };
exportExcel();
assert.deepEqual(Array.from(exported.SheetNames), ['Tổng hợp', 'Miền Nam', 'Miền Trung', 'Miền Bắc']);
assert.equal(exported.Sheets['Tổng hợp'].F20.v, 60);
assert.equal(exported.Sheets['Miền Bắc'].H2.v, 50);
assert.equal(exported.Sheets['Miền Bắc'].K2.v, 'Chưa nhập file PR');

const prBook = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(prBook, XLSX.utils.aoa_to_sheet([
  ['Số chứng từ', 'Trạng thái', 'Ngày tạo', 'Người tạo chứng từ', 'Tên hàng', 'Số lượng', 'ĐVT'],
  ['PR-1', 'APPROVED', '2026-11-03T15:17:28.000+07:00', 'HS017.01_CuaHangNam,', 'Lưới trát tường 1.2m', 13.5, 'KG'],
  ['PR-1', 'APPROVED', '2026-11-03T15:17:28.000+07:00', 'HS017.01_CuaHangNam,', 'Lưới trát tường 1.5m', 2.25, 'KG'],
  ['PR-2', 'REJECTED', '05/11/2026', 'HS018.01_CuaHangTrung,', 'Lưới trát tường 1.2m', 4, 'KG'],
  ['PR-3', 'APPROVED', '2026-11-06', 'HS019.01_CuaHangKhac,', 'Lưới trát tường 1.2m', 8, 'KG'],
  ['PR-4', 'APPROVED', '2026-11-04', 'HS017.01_CuaHangNam,', 'Cục kê bê tông PCA 70', 5, 'Thùng'],
  ['PR-5', 'INCOMPLETE', '2026-11-07', 'HS017.01_CuaHangNam,', 'Lưới trát tường 1.2m', 1, 'KG'],
]), 'Sheet2');
state.pr = parsePr(XLSX.write(prBook, { type: 'buffer', bookType: 'xlsx' }), 'pr.xlsx');
const prMatches = matchPr(state.report, state.pr, state.report.products[0]);
assert.equal(prMatches.productRows, 5);
assert.equal(prMatches.byStore.size, 2);
assert.equal(prMatches.unmatched.size, 1);
assert.equal(prMatches.byStore.get('NAM.01').kg, 16.75);
assert.equal(prMatches.byStore.get('NAM.01').latestDate.display, '07/11/2026');
state.result = calculate();
assert.deepEqual(Array.from(state.result.rows, row => row.prDocuments.length), [2, 1, 0]);
assert.deepEqual(Array.from(state.result.rows, row => row.prKg), [16.75, 4, 0]);
assert.deepEqual(Array.from(state.result.rows, row => row.prDate), ['07/11/2026', '05/11/2026', '']);
exportExcel();
assert.equal(exported.Sheets['Miền Nam'].K2.v, 'Đã gửi');
assert.equal(exported.Sheets['Miền Nam'].L2.v, 16.75);
assert.equal(exported.Sheets['Miền Nam'].N2.v, '07/11/2026');
assert.equal(exported.Sheets['Tổng hợp'].H20.v, 20.75);
assert.equal(exported.Sheets['Miền Bắc'].K2.v, 'Chưa gửi');

fields['#product-name'].value = 'Cục kê bê tông';
const zeroStock = calculate();
assert.equal(zeroStock.total.stock, 0);
assert.equal(zeroStock.total.remaining, 120);
assert.equal(zeroStock.rows[0].prDocuments.length, 1);
assert.equal(zeroStock.rows[0].prKg, 0);
assert.equal(zeroStock.rows[0].prUnconverted, 1);

const duplicateStores = { stores: [
  { id: 'AGI.25', name: 'Bình Sơn' },
  { id: 'BTH.08', name: 'Bình Sơn' },
] };
const duplicatePr = { entries: [
  { documentId: 'PR-5', store: 'HS017.25_BinhSon,', product: 'Cục kê bê tông PCA 70' },
  { documentId: 'PR-6', store: 'BinhSon', product: 'Cục kê bê tông PCA 70' },
  { documentId: 'PR-7', store: 'HS017.99_BinhSon,', product: 'Cục kê bê tông PCA 70' },
] };
const duplicates = matchPr(duplicateStores, duplicatePr, { name: 'Cục kê bê tông' });
assert.deepEqual(Array.from(duplicates.byStore.keys()), ['AGI.25']);
assert.equal(duplicates.unmatched.size, 2);

const aluminumPr = { entries: [
  { documentId: 'PR-8', store: 'HS017.01_CuaHangNam,', product: 'Nhôm thanh khung cửa sổ xám C03318 Xingfa QĐ H55' },
  { documentId: 'PR-9', store: 'HS018.01_CuaHangTrung,', product: 'Nhôm' },
  { documentId: 'PR-10', store: 'HS019.01_CuaHangBac,', product: 'Nhôm thanh loại khác' },
  { documentId: 'PR-11', store: 'HS019.01_CuaHangBac,', product: 'Thang nhôm Xingfa' },
] };
const aluminumMatches = matchPr(state.report, aluminumPr, { name: 'Nhôm Xingfa' });
assert.equal(aluminumMatches.productRows, 1);
assert.deepEqual(Array.from(aluminumMatches.byStore.keys()), ['NAM.01']);

const grouped = renderRegion({ label: 'Miền Nam' }, [
  { id: 'AG.1', province: 'An Giang', name: 'Cửa hàng 1', model: '1A', target: 20, stock: 5, remaining: 15, prDocuments: ['PR-1'], prKg: 15.75, prUnconverted: 1, prDate: '07/11/2026' },
  { id: 'AG.2', province: 'An Giang', name: 'Cửa hàng 2', model: '1A', target: 20, stock: 50, remaining: 0, prDocuments: [] },
  { id: 'KG.1', province: 'Kiên Giang', name: 'Cửa hàng 3', model: 'CHTT', target: 50, stock: 0, remaining: 50, prDocuments: [] },
]);
assert.equal((grouped.match(/class="province-total"/g) || []).length, 2);
assert.match(grouped, /An Giang[\s\S]*?2 cửa hàng[\s\S]*?55[\s\S]*?15[\s\S]*?Cửa hàng 1[\s\S]*?Cửa hàng 2[\s\S]*?Kiên Giang/);
assert.match(grouped, /Cửa hàng 3[\s\S]*?pull-zero/);
assert.match(grouped, /Trạng thái PR/);
assert.match(grouped, /Đã gửi/);
assert.match(grouped, /Chưa gửi/);
assert.match(grouped, /Khối lượng PR/);
assert.match(grouped, /1 dòng chưa quy đổi/);
assert.match(grouped, /Ngày gửi PR[\s\S]*07\/11\/2026/);
const filterRows = [
  { province: 'An Giang', name: 'Long Xuyên' },
  { province: 'An Giang', name: 'Châu Đốc' },
  { province: 'Cần Thơ', name: 'Lòng Hồ' },
];
assert.deepEqual(Array.from(filteredRows(filterRows, 'An Giang', 'long'), row => row.name), ['Long Xuyên']);
assert.deepEqual(Array.from(filteredRows(filterRows, '', 'long'), row => row.name), ['Long Xuyên', 'Lòng Hồ']);
assert.deepEqual(Array.from(filteredRows(filterRows, 'Cần Thơ', 'không có')), []);
console.log('Pull tracking checks passed');

// All matching documents remain visible/exported; other products and stores stay out.
fields['#product-name'].value = 'Lưới trát tường';
state.pr.entries.push(
  { ...state.pr.entries[0], documentId: 'PR-6' },
  { ...state.pr.entries[0], documentId: 'PR-7' },
  { ...state.pr.entries[0], documentId: 'PR-6', product: 'Cục kê bê tông PCA 70' },
  { ...state.pr.entries[0], documentId: 'PR-WRONG', product: 'Lưới mắt cáo' },
);
state.result = calculate();
assert.deepEqual(Array.from(state.result.rows[0].prDocuments), ['PR-1', 'PR-5', 'PR-6', 'PR-7']);
const html = renderRegion({ label: 'Miền Nam' }, state.result.byRegion.nam);
assert.match(html, /Số PR/);
assert.match(html, /<li>PR-1<\/li>[\s\S]*<li>PR-5<\/li>[\s\S]*<li>PR-6<\/li>[\s\S]*<li>PR-7<\/li>/);
assert.equal((html.match(/<li>PR-1<\/li>/g) || []).length, 1);
assert.doesNotMatch(html, /<li>PR-(?:2|3|4|WRONG)<\/li>/);
exportExcel();
assert.equal(exported.Sheets['Miền Nam'].O1.v, 'Số PR');
assert.equal(exported.Sheets['Miền Nam'].O2.v, 'PR-1, PR-5, PR-6, PR-7');
assert.equal(exported.Sheets['Miền Nam']['!autofilter'].ref, 'A1:O2');
fields['#product-name'].value = 'Cục kê bê tông';
state.result = calculate();
assert.deepEqual(Array.from(state.result.rows[0].prDocuments), ['PR-4', 'PR-6']);
assert.doesNotMatch(renderRegion({ label: 'Miền Nam' }, state.result.byRegion.nam), /<li>PR-(?:1|5|7)<\/li>/);
state.result.rows[0].prDocuments = ['PR-<script>'];
assert.match(renderRegion({ label: 'Miền Nam' }, state.result.byRegion.nam), /<li>PR-&lt;script&gt;<\/li>/);
state.pr = null;
state.result = calculate();
assert.doesNotMatch(renderRegion({ label: 'Miền Nam' }, state.result.byRegion.nam), /<li>PR-/);
exportExcel();
assert.equal(exported.Sheets['Miền Nam'].O2.v, '');
assert.match(renderRegion({ label: 'Miền Nam' }, []), /colspan="10"/);
console.log('Multiple PR visibility, product isolation and export checks passed');

// Keep an entire PR snapshot from the last file, preserving repeated lines in that file.
const firstFile = parsePr(XLSX.write(prBook, { type: 'buffer', bookType: 'xlsx' }), 'first.xlsx');
const laterFile = { fileName: 'later.xlsx', entries: [
  { ...firstFile.entries[0], quantity: 20 },
  { ...firstFile.entries[0], quantity: 20 },
  { ...firstFile.entries[0], documentId: 'PR-NEW', product: 'Cục kê bê tông PCA 70', quantity: 3 },
] };
const merged = mergePrFiles([firstFile, laterFile]);
assert.equal(merged.files.length, 2);
assert.equal(merged.replacedDocuments, 1);
const mergedMatch = matchPr(state.report, merged, { name: 'Lưới trát tường' });
assert.equal(mergedMatch.byStore.get('NAM.01').kg, 41);
assert.deepEqual(Array.from(mergedMatch.byStore.get('NAM.01').documents), ['PR-1', 'PR-5']);
assert.equal(matchPr(state.report, mergePrFiles([firstFile, firstFile]), { name: 'Lưới trát tường' }).byStore.get('NAM.01').kg, 16.75);
const differentStore = { fileName: 'other-store.xlsx', entries: [{ ...firstFile.entries[0], store: 'HS018.01_CuaHangTrung,' }] };
assert.equal(matchPr(state.report, mergePrFiles([firstFile, differentStore]), { name: 'Lưới trát tường' }).byStore.get('NAM.01').kg, 16.75);

for (const id of ['#pr-status', '#pr-files', '#clear-pr', '#pr-warning', '#export-pull', '#results']) fields[id] = { textContent: '', innerHTML: '', hidden: false };
globalThis.pullUploadTestDone = false;
globalThis.pullUploadTestError = null;
(async () => {
  const fakeFile = (name, entries) => {
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
      ['Số chứng từ', 'Trạng thái', 'Ngày tạo', 'Người tạo chứng từ', 'Tên hàng', 'Số lượng', 'ĐVT'],
      ...entries.map(e => [e.documentId, e.status, e.created.iso, e.store, e.product, e.quantity, e.unit]),
    ]), 'PR');
    const bytes = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
    return { name, arrayBuffer: async () => bytes };
  };
  state.pr = null;
  state.result = null;
  await uploadPr([fakeFile('first.xlsx', firstFile.entries), fakeFile('later.xlsx', laterFile.entries)]);
  assert.equal(state.pr.files.length, 2);
  assert.match(fields['#pr-status'].textContent, /2 file/);
  assert.match(fields['#pr-files'].innerHTML, /first.xlsx[\s\S]*later.xlsx/);
  fields['#product-name'].value = 'Lưới trát tường';
  state.result = calculate();
  assert.equal(state.result.rows[0].prKg, 41);
  exportExcel();
  assert.equal(exported.Sheets['Miền Nam'].L2.v, 41);
  assert.equal(exported.Sheets['Tổng hợp'].B5.v, 'first.xlsx · later.xlsx');
  removePrFile(1);
  assert.equal(state.pr.files.length, 1);
  assert.equal(state.result, null);
  assert.equal(matchPr(state.report, state.pr, { name: 'Lưới trát tường' }).byStore.get('NAM.01').kg, 16.75);
  await uploadPr([fakeFile('third.xlsx', laterFile.entries)]);
  assert.equal(state.pr.files.length, 2);
  const beforeFailure = state.pr;
  await uploadPr([fakeFile('valid.xlsx', laterFile.entries), { name: 'broken.xlsx', arrayBuffer: async () => { throw Error('Unreadable'); } }]);
  assert.equal(state.pr, beforeFailure);
  assert.match(fields['#pr-warning'].innerHTML, /broken.xlsx/);
  await uploadPr([]);
  assert.equal(state.pr, beforeFailure);
  let finishRead;
  const pending = uploadPr([{ name: 'slow.xlsx', arrayBuffer: () => new Promise(resolve => { finishRead = resolve; }) }]);
  clearPrFiles();
  finishRead(await fakeFile('slow.xlsx', firstFile.entries).arrayBuffer());
  await pending;
  assert.equal(state.pr, null);
  assert.equal(fields['#pr-files'].innerHTML, '');
  assert.equal(fields['#clear-pr'].hidden, true);
  await uploadPr([fakeFile('<first>.xlsx', firstFile.entries)]);
  assert.match(fields['#pr-files'].innerHTML, /&lt;first&gt;.xlsx/);
  removePrFile(0);
  assert.equal(state.pr, null);
  globalThis.pullUploadTestDone = true;
  console.log('Multiple PR uploads, append/remove, overlap, export, failure and cancellation checks passed');
})().catch(error => { globalThis.pullUploadTestError = String(error); throw error; });
