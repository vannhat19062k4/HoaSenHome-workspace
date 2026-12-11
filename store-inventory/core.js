(function(root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.StoreQuota = factory();
})(typeof self !== 'undefined' ? self : this, function() {
  'use strict';
  const norm = v => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/gi,'d').replace(/\s+/g,' ').trim().toLowerCase();
  const regions = ['nam','trung','bac'];
  const regionNames = {nam:'Miền Nam',trung:'Miền Trung',bac:'Miền Bắc'};
  const groups=['Thép xây dựng','Thép hình','Lưới kẽm','Inox - Nhôm','Phụ kiện'];
  const productGroups={v_den:1,v_kem:1,hinh:1,la:1,tam:1,ke_v:1,b40:2,gai:2,han:2,trat:2,matcao:2,day_den:4,dinh:4,concrete:4,inox_ong:3,inox_cuon:3,txd:0};
  // Each region lists [general warehouse, provincial centre, store], in kg.
  // null means no approved minimum, never a zero minimum.
  const rules = [
    {id:'txd',name:'Thép xây dựng',aliases:['THÉP TUYÊN QUANG','Thép rút','Shengli VMS','Phương Bắc','VAS'],noRule:true,targets:[[null,null,null],[null,null,null],[null,null,null]]},
    {id:'v_den',name:'Thép V đen',aliases:['V Nhà Bè','V Đại Việt','Thép V đen'],targets:[[null,2200,1000],[null,2200,1000],[null,1500,800]]},
    {id:'v_kem',name:'Thép V kẽm',aliases:['V Kẽm QT','V Kẽm HS','V kẽm NB','Thép V kẽm'],targets:[[null,2200,1000],[null,2200,1000],[null,600,400]]},
    {id:'hinh',name:'Thép hình I, U, H',aliases:['U An Khánh','U Đại Việt','Thép hình U','I Posco','H Posco','I An Khánh','I Đại Việt'],targets:[[15000,5000,null],[15000,8000,null],[10000,2000,null]]},
    {id:'la',name:'Thép la kẽm',aliases:['La kẽm Đông Kha','Thép la kẽm'],targets:[[5000,500,250],[7000,400,200],[2000,100,200]]},
    {id:'tam',name:'Thép tấm',aliases:['Thép tấm'],targets:[[3000,2000,null],[3000,2000,null],[2000,1200,null]]},
    {id:'ke_v',name:'Kệ V',aliases:['Kệ V lỗ','Kệ V'],modelTargets:{'1A':104,'1B':104,'2A':104,'2B':104,'3A':52,'3B':52,CHTT:52},targets:[[null,null,null],[null,null,null],[null,null,null]]},
    {id:'b40',name:'Lưới B40',aliases:['Lưới 3mm','Lưới B40'],note:'Lấy cột “Lưới 3mm” trong báo cáo; không cộng nguyên liệu dây kẽm 3mm.',targets:[[null,1300,650],[null,1300,650],[null,1650,850]]},
    {id:'gai',name:'Kẽm gai',aliases:['Kẽm gai','Dây thép gai'],targets:[[null,300,150],[null,300,150],[null,null,null]]},
    {id:'han',name:'Lưới thép hàn',aliases:['Lưới thép hàn'],targets:[[2000,800,240],[2000,800,240],[2000,800,240]]},
    {id:'trat',name:'Lưới trát tường',aliases:['Lưới trát tường'],modelTargets:{'1A':100,'1B':100,'2A':80,'2B':80,'3A':60,'3B':60,CHTT:40},targets:[[null,null,null],[null,null,null],[null,null,null]]},
    {id:'matcao',name:'Lưới mắt cáo',aliases:['Lưới mắt cáo'],modelTargets:{'1A':551,'1B':551,'2A':379,'2B':379,'3A':276,'3B':276,CHTT:276},targets:[[null,null,null],[null,null,null],[null,null,null]]},
    {id:'day_den',name:'Dây thép đen',aliases:['Dây thép đen'],targets:[[3000,1200,400],[6000,2400,400],[null,1200,400]]},
    {id:'dinh',name:'Đinh thép',aliases:['Đinh 3','Đinh 5','Đinh 7','Đinh thép'],targets:[[500,250,50],[1000,500,50],[500,250,50]]},
    {id:'concrete',name:'Cục kê bê tông',aliases:['Cục kê bê tông'],unit:'thùng',note:'Đơn vị tồn kho riêng là thùng, dùng trực tiếp số liệu trong báo cáo theo xác nhận của Danny.',modelTargets:{'1A':27,'1B':27,'2A':23,'2B':23,'3A':20,'3B':20,CHTT:17},targets:[[null,null,null],[null,null,null],[null,null,null]]},
    {id:'inox_ong',name:'Inox ống, hộp',aliases:['Inox TT','Inox ống','Inox hộp'],note:'Trong báo cáo, đang ghép “Inox TT” vào Inox ống, hộp. Cần duyệt cách ghép này.',targets:[[4000,2000,null],[4000,2000,null],[3000,1500,null]]},
    {id:'inox_cuon',name:'Inox cuộn',aliases:['Cuộn','Inox cuộn'],targets:[[2000,3000,null],[2000,3000,null],[2000,1500,null]]}
  ];
  const value = (ws,r,c) => { const cell=ws[XLSX.utils.encode_cell({r,c})]; return cell?.t==='e'?null:cell?.v; };
  function classify(model) {
    const n=norm(model).replace(/\s/g,'');
    if (['tk','tongkho'].includes(n)) return 'total';
    return ['1a','1b','2a','2b'].includes(n)?'centre':'store';
  }
  function quota(rule, region, type, model) {
    const ri=regions.indexOf(region);
    if(ri<0) return null;
    if(rule.modelTargets) return rule.modelTargets[String(model??'').trim().toUpperCase()] ?? null;
    return rule.targets[ri][{total:0,centre:1,store:2}[type]] ?? null;
  }
  function read(wb,fileName) {
    const sheetName=wb.SheetNames.find(n=>norm(n)==='chi tiet cua hang');
    if(!sheetName) throw Error('Không tìm thấy sheet “Chi tiết Cửa hàng”.');
    const ws=wb.Sheets[sheetName];
    if(!ws['!ref']) throw Error('Sheet cửa hàng trống.');
    const range=XLSX.utils.decode_range(ws['!ref']);
    let start=-1;
    for(let c=0;c<=range.e.c;c++) if(norm(value(ws,0,c)).startsWith('ton kho')) {start=c;break;}
    if(start<0) throw Error('Không tìm thấy khối TỒN KHO trên dòng 1.');
    // The supplied workbook's top merged cell ends at DG, but stock leaves
    // continue through DM. Use the next row-1 section, not the merged width.
    let end=range.e.c;
    for(let c=start+1;c<=range.e.c;c++) if(value(ws,0,c)!=null&&String(value(ws,0,c)).trim()){end=c-1;break;}
    while(end>start&&!String(value(ws,3,end)??value(ws,2,end)??'').trim())end--;
    if(norm(value(ws,1,start))!=='kg') throw Error('Đơn vị phần tồn kho chưa xác nhận là kg. Cần kiểm tra mẫu báo cáo.');
    // Row 4 contains product leaves. Row 3 totals are deliberately excluded.
    const columns=[];
    let currentGroup=null;
    for(let c=start;c<=end;c++) {
      const heading=norm(value(ws,2,c));
      const category={'thep xay dung':0,'thep hinh':1,'luoi kem':2,'inox':3,'nhom - inox':3,'phu kien':4}[heading];
      if(category!==undefined) currentGroup=groups[category];
      const label=String(value(ws,3,c)??'').trim();
      if(label) columns.push({name:label,col:c,letter:XLSX.utils.encode_col(c),group:currentGroup||'Phụ kiện'});
    }
    const mapping=rules.map(rule=>({...rule,group:groups[productGroups[rule.id]],columns:columns.filter(c=>rule.aliases.some(a=>norm(a)===norm(c.name)))}));
    const excluded=['Kẽm 3.0mm','Dây kẽm 3mm'].map(norm);
    const unmapped=columns.filter(c=>!excluded.includes(norm(c.name))&&!mapping.some(rule=>rule.columns.some(p=>p.col===c.col)));
    for(const column of unmapped) mapping.push({id:'extra_'+column.letter,name:column.name,group:column.group,noRule:true,aliases:[column.name],targets:[[null,null,null],[null,null,null],[null,null,null]],columns:[column]});
    mapping.sort((a,b)=>groups.indexOf(a.group)-groups.indexOf(b.group));
    for(const rule of mapping) {
      const seen=new Set();
      for(const column of rule.columns) {if(seen.has(norm(column.name))) throw Error(`Cột tồn kho bị trùng: ${column.name}.`);seen.add(norm(column.name));}
    }
    const stores=[], seen=new Set(), warnings=[];
    for(let r=4;r<=range.e.r;r++) {
      const id=String(value(ws,r,0)??'').trim();
      if(!id) continue;
      const name=String(value(ws,r,4)??'').trim(), model=String(value(ws,r,5)??'').trim().toUpperCase();
      const region=regions.find(reg=>norm(value(ws,r,2)).replace(/^mien /,'')===({nam:'nam',trung:'trung',bac:'bac'}[reg]));
      const province=String(value(ws,r,3)??'').trim();
      if(!region||!model||!name||!province) throw Error(`Dòng ${r+1}: thiếu miền, tỉnh, cửa hàng hoặc loại cửa hàng (${id}).`);
      if(seen.has(id)) throw Error(`Mã cửa hàng bị lặp: ${id}.`);
      seen.add(id);
      const known=['1A','1B','2A','2B','3A','3B','CHTT','TK','TỔNG KHO'];
      if(!known.includes(model)) warnings.push(`Mô hình ${model} tại ${id} đang áp dụng mức kho CH; cần kiểm tra.`);
      stores.push({id,name,model,region,province,type:classify(model),sourceRow:r+1});
    }
    if(!stores.length) throw Error('Không có dòng cửa hàng hợp lệ.');
    const rows=[];
    for(const store of stores) for(const rule of mapping) {
      const target=quota(rule,store.region,store.type,store.model), parts=rule.columns.map(c=>({column:c.letter,name:c.name,raw:value(ws,store.sourceRow-1,c.col)}));
      const missing=parts.length===0||parts.some(p=>typeof p.raw!=='number'||!Number.isFinite(p.raw));
      const stock=missing?null:parts.reduce((s,p)=>s+p.raw,0);
      const status=rule.noRule?'norule':target===null?'na':stock===null?'missing':stock<0?'invalid':stock+1e-8<target?'short':'ok';
      rows.push({...store,product:rule.id,productName:rule.name,group:rule.group,unit:rule.unit||'kg',target,stock,status,shortage:status==='short'?target-stock:status==='ok'?0:null,ratio:stock!==null&&stock>=0&&target!==null?stock/target:null,source:parts.map(p=>`${p.column}${store.sourceRow}`).join(' + ')});
    }
    // Raw wire is used only by stores operating mesh machines and is out of scope.
    const date=String(value(ws,0,start)).match(/\b\d{1,2}\/\d{1,2}\/\d{4}\b/)?.[0]||'Chưa xác định';
    return {fileName,sheetName,date,stores,rows,mapping,unmapped,warnings,stockRange:`${XLSX.utils.encode_col(start)}:${XLSX.utils.encode_col(end)}`};
  }
  function filter(rows,f={}) {
    const q=norm(f.search);
    return rows.filter(r=>(!f.region||r.region===f.region)&&(!f.province||r.province===f.province)&&(!f.store||r.id===f.store)&&(!f.group||r.group===f.group)&&(!f.product||r.product===f.product)&&(!f.status||r.status===f.status)&&(!q||norm(r.id+' '+r.name).includes(q)));
  }
  function pivot(report,f={}) {
    const products=report.mapping.filter(p=>(!f.group||p.group===f.group)&&(!f.product||p.id===f.product));
    const productIds=new Set(products.map(p=>p.id));
    const candidates=filter(report.rows,{...f,status:''}).filter(r=>productIds.has(r.product));
    const matchingIds=new Set(candidates.filter(r=>!f.status||r.status===f.status).map(r=>r.id));
    const stores=report.stores.filter(s=>matchingIds.has(s.id)).sort((a,b)=>regions.indexOf(a.region)-regions.indexOf(b.region)||a.province.localeCompare(b.province,'vi')||a.id.localeCompare(b.id,'vi',{numeric:true}));
    const values=new Map(candidates.map(r=>[r.id+'|'+r.product,r]));
    return {products,stores,values,cells:candidates.filter(r=>matchingIds.has(r.id))};
  }
  function summary(rows) {
    const applicable=rows.filter(r=>r.target!==null), valid=applicable.filter(r=>r.status==='ok'||r.status==='short');
    const shortageByUnit={};
    for(const row of valid){const unit=row.unit||'kg';shortageByUnit[unit]=(shortageByUnit[unit]||0)+row.shortage;}
    return {stores:new Set(rows.map(r=>r.id)).size,pairs:rows.length,applicable:applicable.length,ok:valid.filter(r=>r.status==='ok').length,short:valid.filter(r=>r.status==='short').length,unknown:applicable.length-valid.length,na:rows.filter(r=>r.status==='na').length,norule:rows.filter(r=>r.status==='norule').length,shortageByUnit};
  }
  return {norm,rules,groups,regions,regionNames,classify,quota,read,filter,pivot,summary};
});
