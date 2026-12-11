'use strict';
const $=id=>document.getElementById(id), Q=StoreQuota;
const escapeHtml=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=(v,d=1)=>v==null?'—':Number(v).toLocaleString('vi-VN',{maximumFractionDigits:d});
const statuses={short:'Thiếu định mức',ok:'Đạt định mức',missing:'Chưa đủ dữ liệu',invalid:'Tồn âm cần kiểm tra',na:'Không áp dụng',norule:'Chưa có định mức'};
const types={total:'Tổng kho',centre:'Kho TT Tỉnh',store:'Kho CH'};
let report=null,page=1,view=null,loadId=0;
const pageSize=50;
const fields=['region','province','store','group','product','status','search'];
const getFilters=()=>Object.fromEntries(fields.map(k=>[k,$(k).value]));
function options(id,items,first) {
  const old=$(id).value;
  $(id).innerHTML=`<option value="">${first}</option>`+items.map(([v,l])=>`<option value="${escapeHtml(v)}">${escapeHtml(l)}</option>`).join('');
  $(id).value=items.some(([v])=>v===old)?old:'';
}
function cascade() {
  const stores=report.stores.filter(s=>!$('region').value||s.region===$('region').value);
  options('province',[...new Set(stores.map(s=>s.province))].sort((a,b)=>a.localeCompare(b,'vi')).map(p=>[p,p]),'Tất cả tỉnh trong miền');
  options('store',stores.filter(s=>!$('province').value||s.province===$('province').value).map(s=>[s.id,`${s.id} · ${s.name}`]),'Tất cả cửa hàng');
  options('product',report.mapping.filter(p=>!$('group').value||p.group===$('group').value).map(p=>[p.id,p.name]),'Tất cả sản phẩm');
}
function metric(label,value,note,kind='') {return `<div class="metric ${kind}"><span>${label}</span><strong>${value}</strong><small>${note}</small></div>`;}
function render() {
  if(!report)return;
  view=Q.pivot(report,getFilters());
  const shortage=new Map();for(const r of view.cells)shortage.set(r.id,(shortage.get(r.id)||0)+Number(r.status==='short'));
  if($('sort').value==='shortage')view.stores.sort((a,b)=>Q.regions.indexOf(a.region)-Q.regions.indexOf(b.region)||a.province.localeCompare(b.province,'vi')||(shortage.get(b.id)||0)-(shortage.get(a.id)||0)||a.id.localeCompare(b.id));
  const s=Q.summary(view.cells), pages=Math.max(1,Math.ceil(view.stores.length/pageSize));page=Math.min(page,pages);
  $('metrics').innerHTML=metric('Cửa hàng đang xem',fmt(s.stores,0),`${view.products.length} sản phẩm trên các cột`)+metric('Thiếu định mức',fmt(s.short,0),'ô sản phẩm tại cửa hàng','warning')+metric('Đạt định mức',fmt(s.ok,0),'ô sản phẩm đạt tối thiểu','good')+metric('Cần bổ sung',(Object.entries(s.shortageByUnit).map(([unit,amount])=>fmt(amount)+' '+unit).join('<br>')||'—'),'Cộng thiếu tại từng cửa hàng','warning')+metric('Chưa đủ dữ liệu',fmt(s.unknown,0),`${s.norule} ô chưa có định mức`);
  $('count').textContent=`${fmt(view.stores.length,0)} cửa hàng · ${view.products.length} sản phẩm · Tồn kho ${report.date}`;
  const groups=Q.groups.map(group=>({group,products:view.products.filter(p=>p.group===group)})).filter(g=>g.products.length);
  $('pivot-head').innerHTML=`<tr><th rowspan="3" class="pinned store-head">Cửa hàng</th><th rowspan="3" class="model-head">Mô hình / loại kho</th>${groups.map((g,i)=>`<th colspan="${g.products.length*3}" class="group-head group-${i%2}">${escapeHtml(g.group)}</th>`).join('')}</tr><tr>${view.products.map(p=>`<th colspan="3" class="product-head">${escapeHtml(p.name)}</th>`).join('')}</tr><tr>${view.products.map(p=>`<th>Định mức (${p.unit||'kg'})</th><th>Tồn thực tế (${p.unit||'kg'})</th><th>Trạng thái (%)</th>`).join('')}</tr>`;
  let previousRegion='',previousProvince='';const rows=[];const colspan=view.products.length*3;
  for(const store of view.stores.slice((page-1)*pageSize,page*pageSize)) {
    if(previousRegion!==store.region){rows.push(`<tr class="region-row"><th class="pinned" colspan="2">${Q.regionNames[store.region]}</th><td colspan="${colspan}"></td></tr>`);previousRegion=store.region;previousProvince='';}
    if(previousProvince!==store.province){rows.push(`<tr class="province-row"><th class="pinned" colspan="2">${escapeHtml(store.province)}</th><td colspan="${colspan}"></td></tr>`);previousProvince=store.province;}
    rows.push(`<tr><th scope="row" class="pinned store-cell"><b>${escapeHtml(store.name)}</b><small>${escapeHtml(store.id)}</small></th><td class="model-cell">${escapeHtml(store.model)}<small>${types[store.type]}</small></td>${view.products.map(p=>{
      const r=view.values.get(store.id+'|'+p.id);const match=!$('status').value||r.status===$('status').value;
      return `<td class="num product-start${match?'':' muted-cell'}">${fmt(r.target)}</td><td class="num${match?'':' muted-cell'}" title="${escapeHtml(report.sheetName+'!'+(r.source||'Không có cột'))}">${fmt(r.stock)}</td><td class="status-cell${match?'':' muted-cell'}"><span class="badge ${r.status}">${r.ratio===null?statuses[r.status]:fmt(r.ratio*100)+'%'}</span>${r.ratio===null?'':`<small>${r.status==='short'?'Thiếu '+fmt(r.shortage)+' '+r.unit:'Đạt'}</small>`}</td>`;
    }).join('')}</tr>`);
  }
  $('body').innerHTML=rows.length?rows.join(''):`<tr><td colspan="${2+colspan}">Không có cửa hàng phù hợp bộ lọc.</td></tr>`;
  $('pivot-table').style.minWidth=(360+view.products.length*340)+'px';
  $('page').textContent=`Trang ${page} / ${pages}`;$('prev').disabled=page===1;$('next').disabled=page===pages;$('csv').disabled=!view.stores.length;
}
function audit() {
  const noTotals=!report.stores.some(s=>s.type==='total');
  $('audit').innerHTML=`<p class="hint">File: ${escapeHtml(report.fileName)} · Sheet: ${escapeHtml(report.sheetName)} · Khối tồn kho: ${report.stockRange} · Đơn vị: kg; riêng Cục kê bê tông dùng thùng</p><div class="audit-note">${noTotals?'Báo cáo này không có dòng Tổng kho được nhận diện; bản thử hiện đối chiếu các cửa hàng. ':''}Dây thép đen thiếu cột dữ liệu sẽ hiển thị “Chưa đủ dữ liệu”, không tính bằng 0.</div><ul class="audit-list">${report.mapping.map(r=>`<li><b>${escapeHtml(r.name)}</b>: ${r.columns.length?r.columns.map(c=>`${escapeHtml(c.name)} (${c.letter})`).join(' + '):'Không có cột tương ứng'}${r.note?`<br><em>${escapeHtml(r.note)}</em>`:''}</li>`).join('')}</ul><p class="hint">Chưa có định mức: ${report.unmapped.map(c=>escapeHtml(c.name)).join(', ')||'Không có'}. Các sản phẩm này vẫn hiển thị tồn thực tế, chưa đánh giá định mức.</p>${report.warnings.map(w=>`<p class="audit-note">${escapeHtml(w)}</p>`).join('')}`;
  $('rules').innerHTML=Q.rules.filter(r=>!r.noRule&&!r.modelTargets).map(r=>`<tr><td>${escapeHtml(r.name)}</td>${r.targets.map(a=>`<td>${a.map(v=>fmt(v,0)).join(' / ')}</td>`).join('')}</tr>`).join('');
  $('model-rules').innerHTML=Q.rules.filter(r=>r.modelTargets).map(r=>`<tr><th scope="row">${escapeHtml(r.name)} (${r.unit||'kg'})</th>${['1A','1B','2A','2B','3A','3B','CHTT'].map(model=>`<td class="num">${fmt(r.modelTargets[model])}</td>`).join('')}</tr>`).join('');
}
async function load(data,name,version) {
  await new Promise(resolve=>setTimeout(resolve,0));
  if(version!==loadId)return;
  const next=Q.read(XLSX.read(new Uint8Array(data),{type:'array'}),name);
  if(version!==loadId)return;
  report=next;page=1;
  fields.forEach(k=>$(k).value='');
  options('group',Q.groups.map(g=>[g,g]),'Tất cả nhóm hàng');cascade();audit();render();
  $('workspace').hidden=false;$('empty').hidden=true;$('error').hidden=true;
  $('source').textContent=`${name} · Tồn ${report.date} · ${report.stores.length} cửa hàng · ${new Set(report.stores.map(s=>s.province)).size} tỉnh`;
}
async function openFile(loader,name,file=null) {
  const version=++loadId;$('source').textContent=`Đang đọc ${name}…`;
  try {
    const data=await loader();
    await load(data,name,version);
    if(version!==loadId)return;
    if(file){
      try {await ReportStore.save(data,file,[report.sheetName]);}
      catch(error){if(version===loadId){$('error').hidden=false;$('error').textContent='Đã đọc file nhưng chưa lưu được để chia sẻ với các công cụ khác: '+error.message;}}
    }
  }catch(e){if(version!==loadId)return;report=null;view=null;$('workspace').hidden=true;$('empty').hidden=false;$('error').textContent=e.message;$('error').hidden=false;$('source').textContent='Chưa đọc được file vừa chọn.';}
}
$('upload').addEventListener('change',e=>{const file=e.target.files[0];if(file)openFile(()=>file.arrayBuffer(),file.name,file);e.target.value='';});
async function useSavedReport(){
  const version=++loadId;
  $('source').textContent='Đang đọc báo cáo dùng chung trong Workspace…';
  try {
    const saved=await ReportStore.load();
    if(version!==loadId)return;
    if(!saved){$('source').textContent='Chưa có báo cáo dùng chung. Hãy chọn file báo cáo ngày.';return;}
    await load(saved.data,saved.fileName,version);
  }catch(error){
    if(version!==loadId)return;
    report=null;view=null;$('workspace').hidden=true;$('empty').hidden=false;
    $('source').textContent='Chưa đọc được báo cáo dùng chung.';
    $('error').textContent=error.message;$('error').hidden=false;
  }
}
$('reload-report').addEventListener('click',useSavedReport);

fields.forEach(k=>$(k).addEventListener(k==='search'?'input':'change',()=>{if(!report)return;if(k==='region'){$('province').value='';$('store').value='';cascade();}else if(k==='province'){$('store').value='';cascade();}else if(k==='group'){$('product').value='';cascade();}page=1;render();}));
$('sort').addEventListener('change',()=>{page=1;render();});
$('reset').addEventListener('click',()=>{fields.forEach(k=>$(k).value='');cascade();page=1;render();});
$('prev').addEventListener('click',()=>{page--;render();});$('next').addEventListener('click',()=>{page++;render();});
$('csv').addEventListener('click',()=>{
  if(!view)return;
  const labels=['Miền','Tỉnh','Mã CH','Cửa hàng','Mô hình','Loại kho'];
  const rows=[labels.concat(view.products.flatMap(p=>[p.group,'',''])),labels.map(()=>null).concat(view.products.flatMap(p=>[p.name,'',''])),labels.map(()=>null).concat(view.products.flatMap(p=>[`Định mức (${p.unit||'kg'})`,`Tồn thực tế (${p.unit||'kg'})`,'Trạng thái (%)']))];
  for(const s of view.stores)rows.push([Q.regionNames[s.region],s.province,s.id,s.name,s.model,types[s.type],...view.products.flatMap(p=>{const r=view.values.get(s.id+'|'+p.id);return [r.target,r.stock,r.ratio===null?statuses[r.status]:r.ratio];})]);
  const ws=XLSX.utils.aoa_to_sheet(rows),merges=labels.map((_,c)=>({s:{r:0,c},e:{r:2,c}}));
  let offset=6;for(const group of Q.groups){const products=view.products.filter(p=>p.group===group);if(!products.length)continue;merges.push({s:{r:0,c:offset},e:{r:0,c:offset+products.length*3-1}});offset+=products.length*3;}
  view.products.forEach((p,i)=>merges.push({s:{r:1,c:6+i*3},e:{r:1,c:8+i*3}}));
  ws['!merges']=merges;ws['!cols']=labels.map((_,i)=>({wch:i===3?28:18})).concat(view.products.flatMap(()=>[{wch:17},{wch:19},{wch:24}]));
  for(let r=3;r<rows.length;r++)for(let i=0;i<view.products.length;i++){const ref=XLSX.utils.encode_cell({r,c:8+i*3});if(ws[ref]?.t==='n')ws[ref].z='0.0%';}
  const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,'Định mức cửa hàng');
  XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet([['File nguồn',report.fileName],['Sheet',report.sheetName],['Ngày tồn kho',report.date],['Ghi chú','Trạng thái (%) = tồn thực tế / định mức tối thiểu. Không bù thiếu giữa các cửa hàng.'],...fields.map(k=>[k,$(k).value])]),'Nguồn và bộ lọc');
  XLSX.writeFile(wb,'pivot_dinh_muc_cua_hang_'+report.date.replaceAll('/','-')+'.xlsx');
});

useSavedReport();
