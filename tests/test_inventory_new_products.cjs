/* Synthetic new-product quotas and province inventory integration. */
(function() {
  const isNode=typeof require==='function';
  const X=isNode?require('../inventory/xlsx.full.min.js'):globalThis.XLSX;
  let Q, N, appSource;
  if(isNode){
    const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
    const ctx={XLSX:X};vm.createContext(ctx);
    for(const file of ['store-inventory/core.js','inventory/new-products.js'])vm.runInContext(fs.readFileSync(path.join(__dirname,'..',file),'utf8'),ctx);
    Q=ctx.StoreQuota;N=ctx.InventoryNewProducts;
    appSource=fs.readFileSync(path.join(__dirname,'../inventory/app.js'),'utf8');
  }else{Q=StoreQuota;N=InventoryNewProducts;appSource=APP_CODE;}
  let passed=0;
  function eq(a,b,label){if(JSON.stringify(a)!==JSON.stringify(b))throw Error(`${label}: ${JSON.stringify(a)} != ${JSON.stringify(b)}`);passed++;}
  function fails(fn,label){let threw=false;try{fn()}catch(e){threw=true}eq(threw,true,label);}
  const models=['1A','1B','2A','2B','3A','3B','CHTT'];
  const names={nam:'An Giang',trung:'Đà Nẵng',bac:'Hà Nội'};
  const provinces=Object.fromEntries(Object.entries(names).map(([region,name])=>[name,{name,region:'mien_'+region,type:'tinh'}]));
  const rows=[['','','','','','','TỒN KHO 23/12/2026'],['','','','','','','Kg'],['','','','','','','PHỤ KIỆN'],['','','','','','','Cục kê bê tông','Lưới trát tường','Kệ V lỗ','Lưới mắt cáo']];
  for(const region of ['nam','trung','bac'])models.forEach((model,i)=>rows.push([region+'.'+i,'',region,names[region],'CH '+region+i,model,1,2.5,3.25,4]));
  const book=X.utils.book_new();X.utils.book_append_sheet(book,X.utils.aoa_to_sheet(rows),'Chi tiết Cửa hàng');
  const built=N.build(book,provinces);
  for(const name of Object.values(names)){
    eq(built.provinces[name].stores,7,'Seven distinct store models/'+name);
    eq(built.provinces[name].quotas,{cuc_ke_be_tong:157,luoi_trat_tuong:520,ke_v:572,luoi_mat_cao:2688},'Independent sum of approved table/'+name);
    eq(built.provinces[name].actual,{cuc_ke_be_tong:7,luoi_trat_tuong:17.5,ke_v:22.75,luoi_mat_cao:28},'Units and decimal stock preserved/'+name);
  }
  const dom={};const document={addEventListener(){},getElementById(id){return dom[id]||(dom[id]={innerHTML:'',textContent:'',classList:{add(){},remove(){}}});}};
  const labels={cuc_ke_be_tong:'Cục kê bê tông',luoi_trat_tuong:'Lưới trát tường',ke_v:'Kệ V',luoi_mat_cao:'Lưới mắt cáo'};
  let csv='', uploadBytes;const storage={};
  document.createElement=()=>({click(){}});
  const api=new Function('document','InventoryNewProducts','StoreQuota','PROVINCES_DATA','PRODUCT_KEYS','PRODUCT_LABELS','REGIONS','QUOTA_LEVELS','localStorage','Blob','URL','setTimeout','XLSX','FileReader','ReportStore',appSource+`;return {AppState,getQuota,calculateNationalSummary,calculateRegionSummary,renderNewProductRules,renderProvinceTable,saveToLocalStorage,loadFromLocalStorage,exportCSV,handleExcelUpload};`)(document,N,Q,provinces,Object.keys(N.products),labels,[],{thap:'Thấp',tb:'Trung bình',cao:'Cao'},{setItem(k,v){storage[k]=v},getItem(k){return storage[k]??null}},function(parts){csv=parts.join('')},{createObjectURL(){return 'test'}},()=>{},X,function(){this.readAsArrayBuffer=()=>this.onload({target:{result:uploadBytes}});},{save:()=>Promise.resolve()});
  eq(api.getQuota('An Giang','cuc_ke_be_tong','thap'),null,'No fabricated quota before import');
  api.AppState.newProductData={...built,fileName:'synthetic.xlsx'};
  api.AppState.actualInventory=Object.fromEntries(Object.entries(built.provinces).map(([name,v])=>[name,v.actual]));
  for(const level of ['thap','tb','cao'])for(const name of Object.values(names))for(const [product,target] of Object.entries(built.provinces[name].quotas))eq(api.getQuota(name,product,level),target,'Low = medium = high/'+name+'/'+product+'/'+level);
  const sum=api.calculateNationalSummary('cao');
  eq(sum.totalQuota,11340,'kg quota excludes cartons');eq(sum.cartonQuota,471,'carton quota is separate');
  eq(sum.totalActual,204.75,'kg actual excludes cartons');eq(sum.cartonActual,21,'carton actual is separate');
  api.renderNewProductRules();api.renderProvinceTable();
  eq(dom['new-products-rules'].innerHTML.includes('Cục kê bê tông (thùng)'),true,'Rule table declares cartons');
  eq(dom['province-table-head'].innerHTML.includes('Lưới mắt cáo (kg)'),true,'Main table declares kg');
  api.saveToLocalStorage();api.AppState.newProductData=null;api.loadFromLocalStorage();
  eq(api.getQuota('An Giang','ke_v','tb'),572,'Model-derived targets survive reload');
  api.exportCSV();eq(csv.includes('Cục kê bê tông (thùng)_ĐM'),true,'CSV unit');eq(csv.includes(',157,7,'),true,'CSV carton quantities');
  const provinceRows=[['','','TỒN KHO 23/12/2026'],['','','Phụ kiện'],['','','Cục kê bê tông','Lưới trát tường','Kệ V lỗ','Lưới mắt cáo'],['','An Giang',99999,99999,99999,99999]];
  X.utils.book_append_sheet(book,X.utils.aoa_to_sheet(provinceRows),'Chi tiết Tỉnh');
  uploadBytes=X.write(book,{type:'array',bookType:'xlsx'});
  api.handleExcelUpload({files:[{name:'upload.xlsx'}],value:'selected'});
  eq(api.AppState.newProductData.fileName,'upload.xlsx','Actual upload sets quota source');
  eq(api.AppState.actualInventory['An Giang'].cuc_ke_be_tong,7,'Store cartons override aggregate sheet including other warehouse stock');
  eq(api.AppState.actualInventory['An Giang'].ke_v,22.75,'Actual upload keeps decimal kg');
  eq(api.getQuota('An Giang','luoi_trat_tuong','cao'),520,'Actual upload applies fixed model quota');
  const before=api.AppState.newProductData;
  const invalidBook=X.utils.book_new();X.utils.book_append_sheet(invalidBook,X.utils.aoa_to_sheet(provinceRows),'Chi tiết Tỉnh');
  uploadBytes=X.write(invalidBook,{type:'array',bookType:'xlsx'});
  api.handleExcelUpload({files:[{name:'missing-store-sheet.xlsx'}],value:'selected'});
  eq(api.AppState.newProductData===before,true,'Bad report cannot replace valid quotas');
  eq(dom.toast.textContent.includes('Chi tiết Cửa hàng'),true,'Missing store details are reported');
  delete book.Sheets['Chi tiết Cửa hàng'].G5;
  eq(N.build(book,provinces).provinces['An Giang'].actual.cuc_ke_be_tong,null,'One missing store stock makes province total unknown');
  book.Sheets['Chi tiết Cửa hàng'].F5={t:'s',v:'4A'};
  fails(()=>N.build(book,provinces),'Unknown model is rejected');
  book.Sheets['Chi tiết Cửa hàng'].F5={t:'s',v:'1A'};
  book.Sheets['Chi tiết Cửa hàng'].D5={t:'s',v:'Unknown province'};
  fails(()=>N.build(book,provinces),'Unknown province is rejected');
  book.Sheets['Chi tiết Cửa hàng'].A5={t:'s',v:'AGI.17'};
  book.Sheets['Chi tiết Cửa hàng'].D5={t:'s',v:'Kiên Giang'};
  eq(N.build(book,provinces).provinces['An Giang'].stores,7,'Current store prefix handles old province name');
  if(typeof console!=='undefined')console.log('New product inventory checks passed:',passed);
  return {passed};
})();
