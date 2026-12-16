/* Run with: node tests/test_store_inventory.cjs. Uses synthetic data only. */
(function () {
  const X=typeof require==='function'?require('../inventory/xlsx.full.min.js'):globalThis.XLSX;
  const Q=typeof require==='function'?require('../store-inventory/core.js'):globalThis.StoreQuota;
  if(typeof require==='function')globalThis.XLSX=X;
  let passed=0;
  function equal(actual,expected,label){if(actual!==expected)throw Error(`${label}: ${actual} != ${expected}`);passed++;}
  const models=['1A','1B','2A','2B','3A','3B','CHTT'];
  const rule=id=>Q.rules.find(r=>r.id===id);
  models.forEach(model=>equal(Q.classify(model),model.endsWith('A')?'centre':'store',`Warehouse type/${model}`));
  equal(Q.classify(' 3a '),'centre','Normalize provincial centre model');
  equal(Q.classify('TK'),'total','General warehouse remains separate');
  for(const region of Q.regions)for(const model of models)
    equal(Q.quota(rule('han'),region,Q.classify(model),model),model.endsWith('A')?800:240,`Welded mesh/${region}/${model}`);
  for(const [id,expected] of [
    ['ke_v',[104,104,104,104,52,52,52]],
    ['trat',[100,100,80,80,60,60,40]],
    ['matcao',[551,551,379,379,276,276,276]],
    ['concrete',[27,27,23,23,20,20,17]],
  ])for(const region of Q.regions)models.forEach((model,i)=>equal(Q.quota(rule(id),region,Q.classify(model),model),expected[i],`${id}/${region}/${model}`));
  equal(Q.quota(rule('ke_v'),'nam','total','TK'),null,'No invented warehouse rule');
  equal(Q.quota(rule('gai'),'bac','centre','2A'),null,'No northern barbed-wire minimum');
  equal(Q.rules.some(r=>r.id==='day3'),false,'Exclude raw 3mm wire');
  const data=[['','','','','','','TỒN KHO 11/12/2026'],['','','','','','','Kg'],['','','','','','','LƯỚI KẼM'],['','','','','','','Lưới 3mm','Lưới thép hàn','Kẽm 3.0mm','Kệ V lỗ','Lưới trát tường','Lưới mắt cáo','Cục kê bê tông'],
    ['TEST.01','','Nam','Tỉnh thử A','CH thử A','CHTT',0,240,99999,52,45,276,14],
    ['TEST.02','','Nam','Tỉnh thử A','CH thử B','2A',3000,800,99999,104,80,379,23],
    ['TEST.03','','Bắc','Tỉnh thử B','CH thử C','1B',1650,800,99999,104,100,551,27]];
  const wb=X.utils.book_new();X.utils.book_append_sheet(wb,X.utils.aoa_to_sheet(data),'Chi tiết Cửa hàng');
  // A merged heading can end before the final product columns in recurring reports.
  wb.Sheets[wb.SheetNames[0]]['!merges']=[{s:{r:0,c:6},e:{r:0,c:8}}];
  let report=Q.read(wb,'synthetic.xlsx');
  const row=(id,product)=>report.rows.find(r=>r.id===id&&r.product===product);
  equal(report.stores.find(s=>s.id==='TEST.03').type,'store','1B is a store warehouse in report');
  equal(row('TEST.03','b40').target,850,'1B uses northern store B40 minimum');
  const centreData=data.map(r=>r.slice());
  centreData[5][5]='3A';
  const centreBook=X.utils.book_new();
  X.utils.book_append_sheet(centreBook,X.utils.aoa_to_sheet(centreData),'Chi tiết Cửa hàng');
  const centreReport=Q.read(centreBook,'centre-model.xlsx');
  const centrePivot=Q.pivot(centreReport,{store:'TEST.02',product:'han'});
  equal(centrePivot.stores[0].type,'centre','3A reaches pivot as provincial centre');
  equal(centrePivot.values.get('TEST.02|han').target,800,'3A pivot uses centre minimum');
  equal(centreReport.rows.find(r=>r.id==='TEST.02'&&r.product==='ke_v').target,52,'3A keeps product-specific model minimum');
  equal(row('TEST.01','concrete').unit,'thùng','Concrete unit');
  equal(row('TEST.01','concrete').stock,14,'Concrete uses reported cartons directly');
  equal(row('TEST.01','concrete').target,17,'CHTT carton target');
  equal(row('TEST.01','concrete').shortage,3,'Three cartons short');
  equal(row('TEST.01','ke_v').status,'ok','Exact minimum is reached');
  equal(row('TEST.01','b40').status,'short','Zero stock is a shortage');
  equal(row('TEST.01','day_den').status,'missing','Missing column is not zero');
  equal(report.rows.some(r=>r.source.includes('I5')),false,'Raw wire excluded from stock');
  const sums=Q.summary([row('TEST.01','b40'),row('TEST.02','b40'),row('TEST.01','concrete')]);
  equal(sums.shortageByUnit.kg,650,'Surplus cannot offset another store shortage');
  equal(sums.shortageByUnit['thùng'],3,'Do not add cartons to kg');
  const pivot=Q.pivot(report,{region:'nam',province:'Tỉnh thử A'});
  equal(pivot.stores.length,2,'One row per store');
  equal(pivot.values.get('TEST.01|b40').target,650,'Correct pivot target');
  equal(Q.pivot(report,{region:'bac',province:'Tỉnh thử A'}).stores.length,0,'Province follows region');
  equal(Q.pivot(report,{product:'b40',status:'short'}).stores.length,1,'Status filters stores');
  const concretePivot=Q.pivot(report,{product:'concrete'});
  equal(concretePivot.products.length,1,'Product filter');
  equal(concretePivot.cells.length,3,'Product filter preserves store rows');
  const sheet=wb.Sheets[wb.SheetNames[0]];
  delete sheet.G5;
  report=Q.read(wb,'synthetic.xlsx');
  equal(row('TEST.01','b40').status,'missing','Blank cell is unknown');
  sheet.G5={t:'n',v:-1};report=Q.read(wb,'synthetic.xlsx');
  equal(row('TEST.01','b40').status,'invalid','Negative inventory is flagged');
  sheet.G5={t:'e',v:7};report=Q.read(wb,'synthetic.xlsx');
  equal(row('TEST.01','b40').status,'missing','Excel errors are not numeric quantities');
  const result={passed};
  if(typeof console!=='undefined')console.log('Store inventory checks passed:',passed);
  return result;
})();
