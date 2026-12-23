(function(root) {
  'use strict';
  const products = {
    cuc_ke_be_tong: { rule: 'concrete', unit: 'thùng' },
    luoi_trat_tuong: { rule: 'trat', unit: 'kg' },
    ke_v: { rule: 'ke_v', unit: 'kg' },
    luoi_mat_cao: { rule: 'matcao', unit: 'kg' },
  };
  function build(workbook, provinces) {
    const Q = root.StoreQuota;
    const report = Q.read(workbook, 'Báo cáo nhập');
    const normalize = name => Q.norm(name).replace(/^(?:tp\.?\s*|tinh\s+)/, '').replace(/[^a-z0-9]/g, '').replace(/^hochiminh$/, 'hcm');
    // Current province prefixes in the recurring store report remain stable even
    // when column D still contains a province name from before the merger.
    const provinceCodes = {
      AGI:'An Giang',CTH:'Cần Thơ',VLO:'Vĩnh Long',TNI:'Tây Ninh',HCM:'TP.HCM',DON:'Đồng Nai',LDO:'Lâm Đồng',
      KHH:'Khánh Hòa',DLA:'Đắk Lắk',GLA:'Gia Lai',QNG:'Quảng Ngãi',DNA:'Đà Nẵng',HUE:'Huế',QTR:'Quảng Trị',
      HTI:'Hà Tĩnh',NAN:'Nghệ An',THO:'Thanh Hóa',NBI:'Ninh Bình',HAN:'Hà Nội',HYE:'Hưng Yên',HPH:'Hải Phòng',
      QNI:'Quảng Ninh',BNI:'Bắc Ninh',LSO:'Lạng Sơn',PTH:'Phú Thọ',SLA:'Sơn La',DBI:'Điện Biên',LCA:'Lào Cai',
      LCH:'Lai Châu',TNG:'Thái Nguyên',TQU:'Tuyên Quang'
    };
    const byStore = new Map();
    const result = {};
    const knownModels = ['1A', '1B', '2A', '2B', '3A', '3B', 'CHTT'];
    for (const store of report.stores) {
      if (store.type === 'total') continue;
      if (!knownModels.includes(store.model)) throw Error(`Chưa có định mức sản phẩm mới cho mô hình ${store.model} (${store.id}).`);
      const matches = Object.entries(provinces).filter(([, province]) => province.type === 'tinh' && province.region === `mien_${store.region}` && normalize(province.name) === normalize(provinceCodes[store.id.split('.')[0]] || store.province));
      if (matches.length !== 1) throw Error(`Không ghép được chính xác tỉnh ${store.province} / ${Q.regionNames[store.region]} cho ${store.id}; chưa cập nhật định mức.`);
      const key = matches[0][0];
      byStore.set(store.id, key);
      if (!result[key]) result[key] = { quotas: {}, actual: {}, stores: 0 };
      result[key].stores++;
      for (const product of Object.keys(products)) {
        result[key].quotas[product] ??= 0;
        if (!(product in result[key].actual)) result[key].actual[product] = 0;
      }
    }
    for (const [product, spec] of Object.entries(products)) {
      for (const row of report.rows.filter(row => row.product === spec.rule && byStore.has(row.id))) {
        if (row.target === null) throw Error(`Thiếu định mức ${row.productName} tại ${row.id}.`);
        const entry = result[byStore.get(row.id)];
        entry.quotas[product] += row.target;
        if (row.stock === null || row.stock < 0) entry.actual[product] = null;
        else if (entry.actual[product] !== null) entry.actual[product] += row.stock;
      }
    }
    return { provinces: result, date: report.date, sheetName: report.sheetName };
  }
  root.InventoryNewProducts = { products, build };
})(typeof self !== 'undefined' ? self : this);
