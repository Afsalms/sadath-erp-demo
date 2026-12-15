/* ==========================================================================
   PlywoodPro – seed.js
   Realistic sample data (Perumbavoor, Kerala plywood cluster).
   Dates are generated relative to today so the dashboard always has
   "today" activity in a demo.
   ========================================================================== */
window.PP = window.PP || {};

(function (PP) {
  'use strict';

  /* Sheet sizes (feet) and thicknesses (mm) — shared masters for every company. */
  PP.DEFAULT_SIZES = [[8, 4], [7, 4], [6, 4], [8, 3], [7, 3], [6, 3]];
  PP.DEFAULT_THICKNESSES = [0.5, 1.5, 1.6, 4, 6, 9, 12, 16, 18, 19, 25];
  PP.sizeName = function (w, h) { return PP.fmt.num(w, w % 1 ? 2 : 0) + ' × ' + PP.fmt.num(h, h % 1 ? 2 : 0) + ' ft'; };
  PP.DEFAULT_VENEER_WIDTHS = [24, 21, 18, 15, 12, 10, 9, 6];
  PP.DEFAULT_BUNDLES = [20, 25];
  PP.veneerWidthName = function (i) { return PP.fmt.num(i, i % 1 ? 1 : 0) + '″'; };
  PP.bundleName = function (n) { return 'Bundle of ' + n; };
  PP.thicknessName = function (mm) { return PP.fmt.num(mm, mm % 1 ? 1 : 0) + ' mm'; };
  PP.ensureSizeMasters = function () {
    var DB = PP.DB;
    if (localStorage.getItem('pp_sizes') === null) {
      DB.saveAll('sizes', PP.DEFAULT_SIZES.map(function (s) {
        return { id: 'size_' + s[0] + 'x' + s[1], name: PP.sizeName(s[0], s[1]), width: s[0], height: s[1], area: s[0] * s[1], status: 'Active', system: true };
      }));
    }
    if (localStorage.getItem('pp_veneerWidths') === null)
      DB.saveAll('veneerWidths', PP.DEFAULT_VENEER_WIDTHS.map(function (i) { return { id: 'vw_' + i, inches: i, status: 'Active', system: true }; }));
    if (localStorage.getItem('pp_bundleSizes') === null)
      DB.saveAll('bundleSizes', PP.DEFAULT_BUNDLES.map(function (n) { return { id: 'bdl_' + n, sheets: n, name: PP.bundleName(n), status: 'Active', system: true }; }));
    if (localStorage.getItem('pp_thicknesses') === null) {
      DB.saveAll('thicknesses', PP.DEFAULT_THICKNESSES.map(function (mm) {
        return { id: 'thk_' + String(mm).replace('.', '_'), name: PP.thicknessName(mm), mm: mm, status: 'Active', system: true };
      }));
    }
  };

  /** Veneer types: log used × length (ft) × thickness → name like Jungle-8feet-0.5mm. */
  PP.DEFAULT_VENEER_SUBS = [['face', 'sub_wood_jungle', 'Jungle', 8, 0.5], ['core', 'sub_wood_rubber', 'Rubber', 8, 1.6]];
  PP.veneerSub = function (v) {
    return { id: 'sub_veneer_' + v[0], categoryId: 'cat_veneer', name: v[2] + '-' + v[3] + 'feet-' + v[4] + 'mm', logSubId: v[1], lengthFt: v[3],
      thicknessId: 'thk_' + String(v[4]).replace('.', '_'), status: 'Active', ownHsn: false, ownGst: false };
  };

  /** Veneer / plywood subcategories and veneer thicknesses needed by production (added once for older data). */
  PP.ensureProductionMasters = function () {
    var DB = PP.DB;
    if (DB.setting('productionMastersAdded', false) && DB.get('subcategories', 'sub_core_short')) return;
    [[0.5, ''], [1.5, ''], [1.6, '']].forEach(function (t) {
      if (!DB.all('thicknesses').some(function (x) { return Number(x.mm) === t[0]; })) DB.insert('thicknesses', { id: 'thk_' + String(t[0]).replace('.', '_'), mm: t[0], name: PP.thicknessName(t[0]), status: 'Active', system: true });
    });
    if (DB.get('categories', 'cat_veneer') && !DB.where('subcategories', function (s) { return s.categoryId === 'cat_veneer'; }).length)
      PP.DEFAULT_VENEER_SUBS.forEach(function (v) { DB.insert('subcategories', PP.veneerSub(v)); });
    if (DB.get('categories', 'cat_core') && !DB.get('subcategories', 'sub_core_short'))
      DB.insert('subcategories', { id: 'sub_core_short', categoryId: 'cat_core', name: 'Short Core', status: 'Active', ownHsn: false, ownGst: false });
    if (DB.get('categories', 'cat_ply') && !DB.where('subcategories', function (s) { return s.categoryId === 'cat_ply'; }).length)
      [['mr', 'MR Grade'], ['bwr', 'BWR Grade']].forEach(function (s) { DB.insert('subcategories', { id: 'sub_ply_' + s[0], categoryId: 'cat_ply', name: s[1], status: 'Active', ownHsn: false, ownGst: false }); });
    DB.setSetting('productionMastersAdded', true);
  };

  PP.seed = function () {
    PP.ensureSizeMasters();
    PP.Company.use('co_own', seedMain);   // Periyar Plywoods Pvt. Ltd. — main books
    PP.Company.use('co_pvb', seedSecond); // Periyar Veneers & Boards LLP — second own company
  };

  function seedMain() {
    var DB = PP.DB;
    var today = PP.today();
    var fyStart = '20' + PP.financialYear(today).slice(0, 2) + '-04-01';
    function day(off) { return PP.addDays(today, -off); }
    function at(off, hh, mm) {
      var d = new Date(day(off) + 'T00:00:00');
      d.setHours(hh, mm || 0, 0, 0);
      return d.toISOString();
    }

    /* ---- settings ---- */
    DB.setSetting('cashOpening', 75000);
    DB.setSetting('cashOpeningDate', fyStart);
    DB.setSetting('productionPermsAdded', true);
    DB.setSetting('tradePermsAdded', true);
    DB.setSetting('wbGstRate', 18); // weighment service, charge entered GST-inclusive
    DB.saveAll('gstRates', PP.DEFAULT_GST_RATES.map(function (r) { return Object.assign({ status: 'Active' }, r); }));

    /* ---- supplier / customer categories, labour departments ---- */
    DB.saveAll('supplierCategories', [['scat_veneer', 'Veneer'], ['scat_wood', 'Wood'], ['scat_face', 'Face']]
      .map(function (c) { return { id: c[0], name: c[1], status: 'Active', system: true }; }));
    DB.saveAll('customerCategories', [['ccat_ply', 'Plywood'], ['ccat_waste', 'Waste']]
      .map(function (c) { return { id: c[0], name: c[1], status: 'Active', system: true }; }));
    DB.saveAll('departments', [['dep_peel', 'Peeling'], ['dep_press', 'Press'], ['dep_dryer', 'Dryer'], ['dep_driver', 'Driver']]
      .map(function (c) { return { id: c[0], name: c[1], status: 'Active' }; }));

    /* ---- roles ---- */
    var allPerms = PP.PERMISSIONS.map(function (p) { return p.key; });
    var roles = [
      { id: 'role_owner', code: 'OWNER', name: 'Owner', description: 'Full access to every module, master data, employees and roles.', system: true, status: 'Active', permissions: allPerms },
      { id: 'role_admin', code: 'ADMIN', name: 'Admin', description: 'Runs weighbridge, production and accounts day to day. Can view but not change master data.', system: true, status: 'Active',
        permissions: ['dashboard.view', 'masters.view', 'slips.view', 'slips.create', 'slips.edit', 'slips.delete', 'stock.view', 'stock.manage', 'production.view', 'production.manage', 'sales.view', 'sales.manage', 'purchase.view', 'purchase.manage', 'accounts.view', 'accounts.manage'] },
      { id: 'role_wb', code: 'WEIGHBRIDGE', name: 'Weighbridge User', description: 'Creates and views weighing slips. No access to accounts or master data.', system: true, status: 'Active',
        permissions: ['dashboard.view', 'slips.view', 'slips.create'] }
    ];
    DB.saveAll('roles', roles);

    /* ---- employees (demo passwords, prototype only) ---- */
    // [id, name, phone, username, password, role, company access]
    var emps = [
      ['emp_owner', 'Anil Varghese', '9847012345', 'owner', 'owner123', 'role_owner', null],
      ['emp_admin', 'Fathima Nazar', '9746023456', 'admin', 'admin123', 'role_admin', null],
      ['emp_acc', 'Shaji Thomas', '9895034567', 'shaji', 'admin123', 'role_admin', ['co_pvb']],
      ['emp_wb1', 'Bijo Paul', '9562045678', 'weigh', 'weigh123', 'role_wb', ['co_own']],
      ['emp_wb2', 'Ramesh Kumar', '8547056789', 'ramesh', 'weigh123', 'role_wb', ['co_own', 'co_pvb']]
    ].map(function (e) {
      return { id: e[0], name: e[1], phone: e[2], username: e[3], password: e[4], roleId: e[5], status: 'Active', createdAt: at(200, 9),
        companyAccess: e[6] ? 'selected' : 'all', companyIds: e[6] || [] };
    });
    DB.saveAll('employees', emps);

    /* ---- companies ---- */
    DB.saveAll('companies', [
      { id: 'co_own', name: 'Periyar Plywoods Pvt. Ltd.', phone: '04842523456', address: 'KIDC Industrial Area, Okkal, Perumbavoor, Ernakulam – 683550', isOwn: true, code: 'PPL', gstin: '32AAACP1234F1Z5', status: 'Active', modules: ['plywood', 'veneer', 'resin', 'weighbridge'] },
      { id: 'co_pvb', name: 'Periyar Veneers & Boards LLP', phone: '04842654321', address: 'Vallam Industrial Estate, Perumbavoor, Ernakulam – 683543', isOwn: true, code: 'PVB', gstin: '32AAJFP5678K1Z2', status: 'Active', modules: ['plywood', 'veneer', 'weighbridge'] },
      { id: 'co_mal', name: 'Malabar Timber Traders', phone: '9847112233', address: 'Pattimattom Road, Perumbavoor, Ernakulam – 683542', isOwn: false, gstin: '32AAFFM5521C1ZK', status: 'Active' },
      { id: 'co_kal', name: 'Kalady Veneers & Co.', phone: '9447223344', address: 'MC Road, Kalady, Ernakulam – 683574', isOwn: false, gstin: '', status: 'Active' }
    ]);

    /* ---- categories (system defaults) + subcategories ---- */
    // GST % used as the default on purchase slips (check rates with your accountant)
    var cats = [['cat_wood', 'Wood', 'WOOD', 18], ['cat_unsize', 'Unsize', 'UNSIZE', 18], ['cat_waste', 'Waste', 'WASTE', 5],
      ['cat_core', 'Core', 'CORE', 18], ['cat_veneer', 'Veneer', 'VENEER', 18], ['cat_ply', 'Plywood', 'PLYWOOD', 18], ['cat_resin', 'Resin', 'RESIN', 18], ['cat_chem', 'Chemicals', 'CHEMICAL', 18]];
    DB.saveAll('categories', cats.map(function (c, i) {
      return { id: c[0], name: c[1], code: c[2], gstRate: c[3], hsn: PP.DEFAULT_HSN[c[2]] || '', system: true, status: 'Active', sort: i + 1 };
    }));
    var subs = [];
    ['cat_wood', 'cat_unsize', 'cat_waste'].forEach(function (cid) {
      ['Panji', 'Murik', 'Rubber', 'Jungle'].forEach(function (n) {
        subs.push({ id: 'sub_' + cid.slice(4) + '_' + n.toLowerCase(), categoryId: cid, name: n, status: 'Active', ownHsn: false, ownGst: false });
      });
    });
    PP.DEFAULT_VENEER_SUBS.forEach(function (v) { subs.push(PP.veneerSub(v)); });
    [['mr', 'MR Grade'], ['bwr', 'BWR Grade']].forEach(function (s) { subs.push({ id: 'sub_ply_' + s[0], categoryId: 'cat_ply', name: s[1], status: 'Active', ownHsn: false, ownGst: false }); });
    subs.push({ id: 'sub_chem_formalin', categoryId: 'cat_chem', name: 'Formalin', status: 'Active', ownHsn: false, ownGst: false });
    subs.push({ id: 'sub_chem_powder', categoryId: 'cat_chem', name: 'Powder', status: 'Active', ownHsn: false, ownGst: false });
    subs.push({ id: 'sub_core_short', categoryId: 'cat_core', name: 'Short Core', status: 'Active', ownHsn: false, ownGst: false });
    DB.saveAll('subcategories', subs);
    DB.setSetting('productionMastersAdded', true);

    /* ---- trade unions ---- */
    DB.saveAll('unions', [
      ['un_citu', 'CITU Headload Workers Union, Perumbavoor', '9447301122', 'CITU Office, Market Road, Perumbavoor'],
      ['un_intuc', 'INTUC Timber & Plywood Workers Union', '9847302233', 'Near Private Bus Stand, Perumbavoor'],
      ['un_bms', 'BMS Chumattu Thozhilali Sangham', '9746303344', 'AM Road, Vallam, Perumbavoor'],
      ['un_stu', 'STU Loading Workers Union', '9895304455', 'Kandanthara, Perumbavoor'],
      ['un_aituc', 'AITUC General Workers Union', '9562305566', 'Okkal Junction, Perumbavoor']
    ].map(function (u) { return { id: u[0], name: u[1], phone: u[2], address: u[3], status: 'Active' }; }));

    /* ---- vehicles ---- */
    DB.saveAll('vehicles', [
      ['veh1', 'KL-40-K-1234', 'Lorry', 10], ['veh2', 'KL-40-M-5678', 'Truck', 6], ['veh3', 'KL-41-B-2468', 'Lorry', 12],
      ['veh4', 'KL-07-CD-9012', 'Mini Truck', 4], ['veh5', 'KL-44-F-3355', 'Tractor', 4], ['veh6', 'TN-38-AB-7788', 'Trailer', 14],
      ['veh7', 'KL-40-P-4411', 'Truck', 6], ['veh8', 'KL-17-H-6620', 'Lorry', 10], ['veh9', 'KL-63-E-1902', 'Mini Truck', 4],
      ['veh10', 'KL-40-T-8080', 'Lorry', 12]
    ].map(function (v) { return { id: v[0], number: v[1], type: v[2], wheels: v[3], status: 'Active' }; }));

    /* ---- parties ---- */
    // [id, name, phone, type, opening, openingType, address, supplierCategory, customerCategory, GSTIN]
    var parties = [
      ['pty1', 'Abdul Rasheed K.', '9847401111', 'Supplier', 45000, 'Payable', 'Thottumugham, Aluva', 'scat_wood', null, ''],
      ['pty2', 'Joseph Mathew Timbers', '9447402222', 'Supplier', 120000, 'Payable', 'Kothamangalam, Ernakulam', 'scat_wood', null, '32ABCPJ4521K1Z3'],
      ['pty3', 'Suresh Kumar P.', '9746403333', 'Supplier', 0, 'Payable', 'Kuruppampady, Perumbavoor', 'scat_wood', null, ''],
      ['pty4', 'Al-Ameen Wood Suppliers', '9895404444', 'Supplier', 68500, 'Payable', 'Vengola, Perumbavoor', 'scat_wood', null, '32AAKFA8812M1ZQ'],
      ['pty5', 'Thomas Varghese', '9562405555', 'Both', 15000, 'Receivable', 'Muvattupuzha, Ernakulam', 'scat_face', 'ccat_waste', ''],
      ['pty6', 'Vinod Plywood Agencies', '9847406666', 'Customer', 86000, 'Receivable', 'Edappally, Kochi', null, 'ccat_ply', '32AAGPV7788B1ZX'],
      ['pty7', 'Kerala Board House', '04842407777', 'Customer', 142500, 'Receivable', 'Kalamassery, Ernakulam', null, 'ccat_ply', '32AADFK2233L1Z8'],
      ['pty8', 'Shibu Antony', '9447408888', 'Both', 0, 'Receivable', 'Angamaly, Ernakulam', 'scat_veneer', 'ccat_waste', ''],
      ['pty9', 'Rajan Saw Mills', '9746409999', 'Supplier', 32000, 'Payable', 'Kodanad, Ernakulam', 'scat_veneer', null, '32AAEPR6655Q1ZD'],
      ['pty10', 'Haneefa & Sons Timber', '9895400011', 'Both', 0, 'Payable', 'Pattimattom, Perumbavoor', 'scat_wood', 'ccat_waste', ''],
      ['pty11', 'Coastal Furniture Works', '9562400022', 'Customer', 54000, 'Receivable', 'Avinashi Road, Coimbatore, Tamil Nadu', null, 'ccat_ply', '33ACCPC1122D1Z4'],
      ['pty12', 'Sree Durga Face Veneers', '9846400033', 'Supplier', 27500, 'Payable', 'Kalady, Ernakulam', 'scat_face', null, '32ABJFS3344H1ZP'],
      ['pty13', 'Malabar Resins & Chemicals', '9847400044', 'Supplier', 0, 'Payable', 'Edayar Industrial Area, Ernakulam', null, null, '32AAHCM5566P1Z2']
    ].map(function (p) {
      return { id: p[0], name: p[1], phone: p[2], type: p[3], openingBalance: p[4], openingType: p[5], openingDate: fyStart, address: p[6],
        supplierCategoryId: p[7], customerCategoryId: p[8], gstin: p[9], status: 'Active' };
    });
    DB.saveAll('parties', parties);

    /* ---- banks ---- */
    DB.saveAll('banks', [
      ['bank_fed', 'Federal Bank', 'Periyar Plywoods Pvt. Ltd.', '10560200004521', 'Perumbavoor', 'FDRL0001056', 845000],
      ['bank_sbi', 'State Bank of India', 'Periyar Plywoods Pvt. Ltd.', '38291045672', 'Perumbavoor Town', 'SBIN0070451', 512300],
      ['bank_sib', 'South Indian Bank', 'Periyar Plywoods Pvt. Ltd.', '0123073000045678', 'Okkal', 'SIBL0000123', 186750],
      ['bank_hdfc', 'HDFC Bank', 'Periyar Plywoods – Current A/c', '50200012345678', 'Aluva', 'HDFC0001847', 263400],
      ['bank_csb', 'CSB Bank', 'Periyar Plywoods – Payroll A/c', '004501234567', 'Kalady', 'CSBK0000045', 95000]
    ].map(function (b) {
      return { id: b[0], bankName: b[1], accountName: b[2], accountNumber: b[3], branch: b[4], ifsc: b[5], openingBalance: b[6], openingDate: fyStart, status: 'Active' };
    }));

    /* ---- weighing slips ----
       [daysAgo, hour, company, category, sub, party, vehicle, union, gross, tare, charge, chargeMode, deduction, rate, unionCh, tea, createdBy] */
    var slipDefs = [
      [11, 9, 'co_own', 'cat_wood', 'rubber', 'pty1', 'veh1', 'un_citu', 21450, 8920, 150, 'Cash', 180, 7.2, 1200, 150, 'emp_wb1'],
      [10, 11, 'co_mal', 'cat_ply', null, 'pty6', 'veh4', 'un_intuc', 7840, 3560, 100, 'Cash', 0, 0, 0, 0, 'emp_wb1'],
      [9, 10, 'co_own', 'cat_waste', 'panji', 'pty3', 'veh2', 'un_bms', 12680, 6240, 120, 'Cash', 0, 2.6, 0, 0, 'emp_wb2'],
      [8, 15, 'co_own', 'cat_wood', 'panji', 'pty2', 'veh3', 'un_citu', 24360, 9840, 150, 'Party', 240, 6.4, 1500, 200, 'emp_wb1'],
      [7, 9, 'co_kal', 'cat_core', null, 'pty7', 'veh9', 'un_stu', 6920, 3110, 100, 'Party', 0, 0, 0, 0, 'emp_wb2'],
      [6, 12, 'co_own', 'cat_unsize', 'murik', 'pty4', 'veh7', 'un_intuc', 15240, 6980, 120, 'Cash', 0, 4.4, 0, 0, 'emp_wb1'],
      [5, 10, 'co_own', 'cat_wood', 'jungle', 'pty9', 'veh8', 'un_aituc', 19870, 8460, 150, 'Cash', 150, 5.8, 1100, 150, 'emp_admin'],
      [4, 14, 'co_mal', 'cat_wood', 'rubber', 'pty5', 'veh5', 'un_bms', 9640, 4120, 100, 'Cash', 0, 0, 0, 0, 'emp_wb2'],
      [3, 9, 'co_own', 'cat_waste', 'rubber', 'pty10', 'veh2', 'un_citu', 11360, 6210, 120, 'Cash', 0, 2.4, 0, 0, 'emp_wb1'],
      [3, 16, 'co_kal', 'cat_resin', null, 'pty8', 'veh6', 'un_stu', 28450, 12380, 200, 'Cash', 0, 0, 0, 0, 'emp_wb2'],
      [2, 11, 'co_own', 'cat_wood', 'murik', 'pty1', 'veh10', 'un_citu', 22980, 9310, 150, 'Cash', 210, 6.9, 1300, 150, 'emp_wb1'],
      [1, 10, 'co_own', 'cat_unsize', 'rubber', 'pty5', 'veh1', 'un_intuc', 14120, 8890, 120, 'Party', 0, 4.8, 0, 0, 'emp_wb2'],
      [1, 15, 'co_mal', 'cat_ply', null, 'pty11', 'veh9', 'un_aituc', 6480, 3090, 100, 'Cash', 0, 0, 0, 0, 'emp_wb1'],
      [0, 8, 'co_own', 'cat_wood', 'rubber', 'pty4', 'veh3', 'un_citu', 23640, 9820, 150, 'Party', 200, 7.1, 1400, 200, 'emp_wb1', 'Draft'],
      [0, 10, 'co_kal', 'cat_wood', 'panji', 'pty8', 'veh7', 'un_bms', 16820, 7010, 120, 'Cash', 0, 0, 0, 0, 'emp_wb2'],
      [0, 11, 'co_own', 'cat_waste', 'jungle', 'pty3', 'veh2', 'un_stu', 10930, 6190, 120, 'Cash', 0, 2.5, 0, 0, 'emp_wb1'],
      [0, 12, 'co_own', 'cat_unsize', 'panji', 'pty10', 'veh8', 'un_intuc', 13760, 8410, 120, 'Cash', 0, 4.6, 0, 0, 'emp_wb2']
    ];
    DB.saveAll('slips', []);
    DB.saveAll('ledger', []);
    DB.saveAll('stock', []);
    DB.saveAll('stockAdjustments', []);
    DB.setSetting('stockPermsAdded', true);
    slipDefs.forEach(function (s) {
      var createdAt = at(s[0], s[1], 10 + (s[6].length * 7) % 40);
      var date = day(s[0]);
      var emp = DB.get('employees', s[16]);
      var catCode = DB.get('categories', s[3]).code;
      var scenario = PP.slipScenario(s[2], s[3]);
      var slip = {
        id: PP.uid('slp'), slipNo: PP.nextNumber('WB', date, 'slips', 'slipNo'), createdAt: createdAt, date: date,
        createdBy: emp.id, createdByName: emp.name,
        companyId: s[2], categoryId: s[3], subcategoryId: s[4] ? 'sub_' + s[3].slice(4) + '_' + s[4] : null,
        unionId: s[7], partyId: s[5], vehicleId: s[6],
        gross: s[8], tare: s[9], net: s[8] - s[9], charge: s[10], chargeMode: s[11],
        scenario: scenario,
        deduction: scenario === 'WOOD' ? s[12] : 0, rate: scenario ? s[13] : 0,
        unionCharge: scenario === 'WOOD' ? s[14] : 0, teaCharge: scenario === 'WOOD' ? s[15] : 0,
        remarks: catCode === 'WOOD' && !scenario ? 'Weighment only – external company' : '',
        status: s[17] || 'Active', sample: true, images: { front: true, back: s[17] !== 'Draft', gross: true, tare: true }
      };
      slip.netRate = PP.calcNetRate(scenario, slip);
      var pty = DB.get('parties', s[5]);
      var tax = PP.itemTax(slip.categoryId, slip.subcategoryId);
      slip.hsn = tax.hsn;
      slip.gstRate = scenario && pty.gstin ? tax.gstRate : 0;
      slip.taxable = scenario ? PP.Gst.slipTaxable(scenario, slip) : 0;
      slip.gstAmount = PP.round2(slip.taxable * slip.gstRate / 100);
      slip.totalPayable = PP.round2(slip.netRate + slip.gstAmount);
      slip.chargeGstRate = 18;
      slip.chargeGst = PP.Gst.splitInclusive(slip.charge, 18).gst;
      DB.insert('slips', slip);
      PP.Ledger.postSlip(slip);
    });

    /* ---- payments & receipts ---- */
    function voucher(kind, prefix, off, party, amount, mode, bank, ref, desc) {
      var date = day(off);
      var v = {
        id: PP.uid(kind.slice(0, 3)), number: PP.nextNumber(prefix, date, kind + 's', 'number'), date: date,
        partyId: party, amount: amount, mode: mode, bankId: PP.modeNeedsBank(mode) ? bank : null,
        reference: ref, description: desc, createdAt: at(off, 13, 5), createdBy: 'emp_admin'
      };
      DB.insert(kind + 's', v);
      PP.Ledger.postVoucher(kind, v);
    }
    DB.saveAll('payments', []);
    DB.saveAll('receipts', []);
    voucher('payment', 'PAY', 10, 'pty1', 45000, 'Bank Transfer', 'bank_fed', 'NEFT/FDRL/88213', 'Opening balance settled');
    voucher('payment', 'PAY', 9, 'pty2', 60000, 'Cheque', 'bank_sbi', 'CHQ 004512', 'Part payment – old dues');
    voucher('payment', 'PAY', 6, 'pty3', 16000, 'Cash', null, '', 'Waste load payment');
    voucher('payment', 'PAY', 4, 'pty4', 50000, 'UPI', 'bank_hdfc', 'UPI 6021884512', 'Advance against supplies');
    voucher('payment', 'PAY', 2, 'pty9', 40000, 'Bank Transfer', 'bank_fed', 'IMPS 7745120', 'Jungle wood load');
    voucher('payment', 'PAY', 0, 'pty1', 50000, 'Cheque', 'bank_sbi', 'CHQ 004519', 'Rubber wood loads');
    voucher('receipt', 'RCT', 9, 'pty6', 40000, 'Bank Transfer', 'bank_fed', 'NEFT 31A20455', 'Against opening balance');
    voucher('receipt', 'RCT', 7, 'pty7', 75000, 'Cheque', 'bank_sib', 'CHQ 120044', 'Part payment');
    voucher('receipt', 'RCT', 5, 'pty5', 15000, 'Cash', null, '', 'Opening balance cleared');
    voucher('receipt', 'RCT', 3, 'pty11', 30000, 'UPI', 'bank_hdfc', 'UPI 5521907733', '');
    voucher('receipt', 'RCT', 1, 'pty8', 12000, 'Cash', null, '', 'Weighment and resin handling');
    voucher('receipt', 'RCT', 0, 'pty7', 42500, 'Bank Transfer', 'bank_fed', 'RTGS FDRL26119', 'Balance payment');

    /* ---- account heads ---- */
    DB.saveAll('heads', [
      { id: 'hd_wb', kind: 'income', name: PP.WB_INCOME_HEAD, system: true, auto: true },
      { id: 'hd_plysale', kind: 'income', name: 'Plywood Sales', system: true },
      { id: 'hd_wastesale', kind: 'income', name: 'Waste Sales', system: true },
      { id: 'hd_scrap', kind: 'income', name: 'Scrap Sale', system: true },
      { id: 'hd_rent', kind: 'income', name: 'Rent Received', system: true },
      { id: 'hd_comm', kind: 'income', name: 'Commission Received', system: true },
      { id: 'hd_oinc', kind: 'income', name: 'Other Income', system: true },
      { id: 'hd_elec', kind: 'expense', name: 'Electricity', system: true },
      { id: 'hd_fuel', kind: 'expense', name: 'Diesel & Fuel', system: true },
      { id: 'hd_sal', kind: 'expense', name: 'Salaries & Wages', system: true },
      { id: 'hd_tea', kind: 'expense', name: 'Tea & Refreshments', system: true },
      { id: 'hd_rep', kind: 'expense', name: 'Repairs & Maintenance', system: true },
      { id: 'hd_load', kind: 'expense', name: 'Loading & Unloading', system: true },
      { id: 'hd_off', kind: 'expense', name: 'Office Expenses', system: true },
      { id: 'hd_oexp', kind: 'expense', name: 'Other Expenses', system: true }
    ]);

    /* ---- manual income / expense ---- */
    DB.saveAll('incomeExpenses', []);
    function ie(kind, off, head, party, amount, mode, bank, desc, gstRate) {
      var date = day(off);
      var r = {
        id: PP.uid(kind.slice(0, 3)), kind: kind, number: PP.nextNumber(kind === 'income' ? 'INC' : 'EXP', date, 'incomeExpenses', 'number'),
        date: date, head: head, partyId: party, amount: amount, gstRate: gstRate || 0, gstAmount: PP.round2(amount * (gstRate || 0) / 100),
        mode: mode, bankId: PP.modeNeedsBank(mode) ? bank : null,
        description: desc, createdAt: at(off, 17, 20), createdBy: 'emp_admin'
      };
      DB.insert('incomeExpenses', r);
      PP.Ledger.postIncomeExpense(r);
    }
    ie('income', 2, 'Waste Sales', 'pty8', 24600, 'Cash', null, 'Core waste – 2 loads', 5);
    ie('income', 8, 'Scrap Sale', 'pty10', 18500, 'Cash', null, 'Sold veneer scrap – 1 load', 5);
    ie('income', 5, 'Rent Received', null, 25000, 'Bank Transfer', 'bank_sib', 'Godown rent – Vallam', 18);
    ie('income', 0, 'Commission Received', 'pty6', 6200, 'UPI', 'bank_hdfc', 'Commission on board sale', 18);
    ie('expense', 10, 'Electricity', null, 38640, 'Bank Transfer', 'bank_fed', 'KSEB bill – weighbridge & yard');
    ie('expense', 7, 'Diesel & Fuel', null, 12400, 'Cash', null, 'Diesel for loader');
    ie('expense', 6, 'Salaries & Wages', null, 68000, 'Bank Transfer', 'bank_csb', 'Weighbridge office staff salary');
    ie('expense', 3, 'Repairs & Maintenance', null, 7850, 'UPI', 'bank_hdfc', 'Load cell calibration', 18);
    ie('expense', 2, 'Office Expenses', null, 2400, 'Cash', null, 'Printer cartridges and slip paper', 18);
    ie('expense', 1, 'Loading & Unloading', 'pty1', 3200, 'Cash', null, 'Extra unloading charges');
    ie('expense', 0, 'Tea & Refreshments', null, 640, 'Cash', null, 'Tea for drivers and staff');

    /* ---- stock adjustments (opening stock + issues to production) ---- */
    function adj(off, dir, cat, sub, qty, reason, remarks, rate) {
      var date = off === 'fy' ? fyStart : day(off);
      var a = {
        id: PP.uid('adj'), number: PP.nextNumber('STK', date, 'stockAdjustments', 'number'), date: date, direction: dir,
        categoryId: cat, subcategoryId: sub ? 'sub_' + cat.slice(4) + '_' + sub : null, qty: qty, rate: rate || 0, reason: reason, remarks: remarks,
        createdAt: off === 'fy' ? fyStart + 'T09:00:00.000Z' : at(off, 18, 0), createdBy: 'emp_admin', createdByName: 'Fathima Nazar'
      };
      DB.insert('stockAdjustments', a);
      PP.Stock.postAdjustment(a);
    }
    adj('fy', 'In', 'cat_wood', 'rubber', 18500, 'Opening stock', 'Yard count on 1 April', 7);
    adj('fy', 'In', 'cat_wood', 'panji', 9200, 'Opening stock', 'Yard count on 1 April', 6.3);
    adj('fy', 'In', 'cat_waste', 'rubber', 4300, 'Opening stock', 'Yard count on 1 April', 2.4);
    adj(9, 'Out', 'cat_wood', 'rubber', 16000, 'Issued to production', 'Peeling line 1');
    adj(6, 'Out', 'cat_wood', 'panji', 12500, 'Issued to production', 'Peeling line 2');
    adj(4, 'Out', 'cat_waste', 'panji', 5000, 'Issued to production', 'Boiler fuel');
    adj(2, 'Out', 'cat_unsize', 'murik', 6000, 'Issued to production', 'Core making');
    adj(1, 'Out', 'cat_wood', 'jungle', 450, 'Wastage / loss', 'Rotten logs removed');

    /* ---- production: resin stock, BOMs, a peeling run and a pressing run ---- */
    var resinAdj = { id: PP.uid('adj'), number: PP.nextNumber('STK', fyStart, 'stockAdjustments', 'number'), date: fyStart, direction: 'In', categoryId: 'cat_resin', subcategoryId: null,
      qty: 2500, rate: 68, unit: 'kg', reason: 'Opening stock', remarks: 'PF resin drums', createdAt: fyStart + 'T09:00:00.000Z', createdBy: 'emp_admin', createdByName: 'Fathima Nazar' };
    DB.insert('stockAdjustments', resinAdj);
    PP.Stock.postAdjustment(resinAdj);
    [['sub_chem_formalin', 8000, 28, 'Formalin drums'], ['sub_chem_powder', 3000, 42, 'Urea powder bags']].forEach(function (o) {
      var a = { id: PP.uid('adj'), number: PP.nextNumber('STK', fyStart, 'stockAdjustments', 'number'), date: fyStart, direction: 'In', categoryId: 'cat_chem', subcategoryId: o[0],
        qty: o[1], rate: o[2], unit: 'kg', reason: 'Opening stock', remarks: o[3], createdAt: fyStart + 'T09:05:00.000Z', createdBy: 'emp_admin', createdByName: 'Fathima Nazar' };
      DB.insert('stockAdjustments', a); PP.Stock.postAdjustment(a);
    });
    function withExtra(b) { b.otherCost = PP.Production.extraPerUnit(b); return b; }
    DB.saveAll('boms', [
      { id: 'bom_mr18', subcategoryId: 'sub_ply_mr', sizeId: 'size_8x4', thicknessId: 'thk_18', resinKg: 3.2, resinSubId: null, labour: 60, expenses: [{ name: 'Electricity', amount: 15 }, { name: 'Hot press fuel', amount: 10 }], wastePct: 3, status: 'Active',
        lines: [{ subcategoryId: 'sub_veneer_face', qty: 64 }, { subcategoryId: 'sub_veneer_core', qty: 352 }], remarks: 'MR glue, 13-ply build (2 face + 11 core layers of 32 sq ft)' },
      { id: 'bom_bwr12', subcategoryId: 'sub_ply_bwr', sizeId: 'size_8x4', thicknessId: 'thk_12', resinKg: 2.6, resinSubId: null, labour: 50, expenses: [{ name: 'Electricity', amount: 12 }, { name: 'Hot press fuel', amount: 8 }], wastePct: 3, status: 'Active',
        lines: [{ subcategoryId: 'sub_veneer_face', qty: 64 }, { subcategoryId: 'sub_veneer_core', qty: 224 }], remarks: 'Phenol bonded (2 face + 7 core layers)' }
    ].map(function (b) { b.name = PP.Production.bomName(b); return withExtra(b); }));
    DB.saveAll('veneerBoms', [
      { id: 'vbom_face', subcategoryId: 'sub_veneer_face', logCategoryId: 'cat_wood', logSubId: 'sub_wood_jungle', sqftPerTon: 9000, wasteKgPerTon: 300, wasteSubId: 'sub_waste_jungle', shortCoreSqftPerTon: 0,
        labour: 0.10, expenses: [{ name: 'Electricity', amount: 0.03 }, { name: 'Peeler maintenance', amount: 0.02 }], status: 'Active', remarks: 'Face veneer, rotary peeler 1' },
      { id: 'vbom_core', subcategoryId: 'sub_veneer_core', logCategoryId: 'cat_wood', logSubId: 'sub_wood_rubber', sqftPerTon: 3000, wasteKgPerTon: 250, wasteSubId: 'sub_waste_rubber', shortCoreSqftPerTon: 400,
        labour: 0.08, expenses: [{ name: 'Electricity', amount: 0.03 }, { name: 'Dryer fuel', amount: 0.01 }], status: 'Active', remarks: 'Core veneer, rotary peeler 2' }
    ].map(function (v) { v.name = DB.get('subcategories', v.subcategoryId).name; return withExtra(v); }));
    DB.saveAll('resinBoms', [
      withExtra({ id: 'rbom_uf', name: 'UF resin – 1,000 kg batch', resinSubId: null, outputKg: 980, lines: [{ key: 'cat_chem|sub_chem_formalin', qty: 620 }, { key: 'cat_chem|sub_chem_powder', qty: 380 }],
        labour: 600, expenses: [{ name: 'Boiler steam', amount: 400 }, { name: 'Electricity', amount: 150 }], status: 'Active', remarks: 'Reactor 1, about 4 hours' })
    ]);
    DB.saveAll('productions', []);
    var vdate = day(5);
    // counted like the client's veneer counter: widths × count (nos or bundles); sq ft = sheets × length × width × mm ÷ 144
    var vc = PP.Production.veneerCalc([
      { veneerBomId: 'vbom_face', rows: [{ widthIn: 24, unit: 'bdl_25', count: 40 }, { widthIn: 21, unit: 'bdl_20', count: 40 }, { widthIn: 18, unit: 'nos', count: 800 },
        { widthIn: 15, unit: 'nos', count: 500 }, { widthIn: 12, unit: 'nos', count: 300 }, { widthIn: 9, unit: 'nos', count: 100 }] },
      { veneerBomId: 'vbom_core', rows: [{ widthIn: 24, unit: 'bdl_25', count: 24 }, { widthIn: 21, unit: 'bdl_20', count: 20 }, { widthIn: 18, unit: 'nos', count: 400 },
        { widthIn: 15, unit: 'nos', count: 300 }, { widthIn: 12, unit: 'nos', count: 200 }, { widthIn: 9, unit: 'nos', count: 100 }, { widthIn: 6, unit: 'nos', count: 50 }] }
    ], vdate);
    var vp = { id: PP.uid('prd'), kind: 'veneer', number: PP.nextNumber('VNR', vdate, 'productions', 'number'), date: vdate, remarks: 'Rotary peelers 1 & 2',
      sections: vc.sections, outputs: vc.outputs, consumption: vc.consumption, byproducts: vc.byproducts, otherCost: vc.labour,
      productName: 'Jungle-8feet-0.5mm, Rubber-8feet-1.6mm', createdAt: at(5, 18, 40), createdBy: 'emp_admin', createdByName: 'Fathima Nazar' };
    DB.insert('productions', vp);
    DB.update('productions', vp.id, { materialsCost: PP.Production.postVeneer(vp) });
    // resin: two batches cooked 3 days ago
    var rb = DB.get('resinBoms', 'rbom_uf'), rdate = day(3);
    var rp = { id: PP.uid('prd'), kind: 'resin', number: PP.nextNumber('RSN', rdate, 'productions', 'number'), date: rdate, remarks: 'Reactor 1, morning and afternoon cooks',
      items: [{ bomId: rb.id, productName: rb.name, outputKey: PP.Production.resinOutputKey(rb), qty: 2, outQty: 1945, otherCost: PP.round2(rb.otherCost * 2),
        consumption: rb.lines.map(function (l) { return { key: l.key, perUnit: l.qty, required: l.qty * 2, qty: l.qty * 2 + (l.key === 'cat_chem|sub_chem_formalin' ? 25 : 0) }; }) }],
      createdAt: at(3, 17, 20), createdBy: 'emp_admin', createdByName: 'Fathima Nazar' };
    rp.productName = rb.name; rp.otherCost = rp.items[0].otherCost;
    DB.insert('productions', rp);
    DB.update('productions', rp.id, { items: rp.items, materialsCost: PP.Production.postItems(rp) });
    // plywood: two products pressed in one entry 2 days ago
    var pdate = day(2), w = 1.03;
    var pItems = [['bom_mr18', 80, 6], ['bom_bwr12', 40, 0]].map(function (o) {
      var b = DB.get('boms', o[0]), n = o[1];
      var cons = b.lines.map(function (l) { var r = PP.round2(l.qty * n * w); return { key: PP.Production.lineKey(l), perUnit: l.qty, required: r, qty: r }; })
        .concat([{ key: PP.Stock.key('cat_resin', null), perUnit: b.resinKg, required: PP.round2(b.resinKg * n * w), qty: PP.round2(b.resinKg * n * w + o[2]) }]);
      return { bomId: b.id, productName: b.name, outputKey: PP.Production.bomOutputKey(b), qty: n, outQty: n, otherCost: PP.round2(b.otherCost * n), consumption: cons };
    });
    var pp = { id: PP.uid('prd'), kind: 'plywood', number: PP.nextNumber('PRD', pdate, 'productions', 'number'), date: pdate, items: pItems,
      productName: pItems.map(function (i) { return i.productName; }).join(', '), boards: 120, otherCost: pItems.reduce(function (s, i) { return s + i.otherCost; }, 0),
      remarks: 'Hot press 2', createdAt: at(2, 19, 10), createdBy: 'emp_admin', createdByName: 'Fathima Nazar' };
    DB.insert('productions', pp);
    DB.update('productions', pp.id, { items: pp.items, materialsCost: PP.Production.postItems(pp) });
    // dryer log
    DB.saveAll('dryerLogs', []);
    [[3, 8, 'Dryer 1', 6, 7.5, 'Started after boiler warm-up'], [3, 14, 'Dryer 1', 6, 8.2, ''], [2, 9, 'Dryer 2', 5, 7.8, ''], [1, 10, 'Dryer 1', 7, 8.0, 'Extra hand for core veneer'], [0, 9, 'Dryer 1', 6, 7.6, '']].forEach(function (d) {
      var dt = at(d[0], d[1], 5);
      DB.insert('dryerLogs', { dateTime: day(d[0]) + 'T' + String(d[1]).padStart(2, '0') + ':05', dryer: d[2], employees: d[3], steam: d[4], remarks: d[5], hasPhoto: false,
        createdAt: dt, createdBy: 'emp_admin', createdByName: 'Fathima Nazar' });
    });

    /* ---- sales & purchase: opening plywood stock, invoices and raw-material purchases ---- */
    [['sub_ply_mr', 'thk_9', 500, 620], ['sub_ply_bwr', 'thk_12', 400, 980], ['sub_ply_mr', 'thk_18', 200, 1150]].forEach(function (o) {
      var a = { id: PP.uid('adj'), number: PP.nextNumber('STK', fyStart, 'stockAdjustments', 'number'), date: fyStart, direction: 'In', categoryId: 'cat_ply', subcategoryId: o[0],
        sizeId: 'size_8x4', thicknessId: o[1], qty: o[2], rate: o[3], unit: 'sheets', reason: 'Opening stock', remarks: 'Counted on ' + PP.fmt.date(fyStart),
        createdAt: fyStart + 'T09:10:00.000Z', createdBy: 'emp_admin', createdByName: 'Fathima Nazar' };
      DB.insert('stockAdjustments', a); PP.Stock.postAdjustment(a);
    });
    function ply(sub, thk) { return PP.Stock.key('cat_ply', sub, 'size_8x4', thk); }
    function trade(kind, off, hh, partyId, lines, paid, mode, bankId, extra) {
      var K = PP.Trade.KINDS[kind], date = day(off);
      lines = lines.map(function (l) { var p = PP.Stock.parseKey(l[0]), tax = PP.itemTax(p.categoryId, p.subcategoryId); return { key: l[0], qty: l[1], rate: l[2], gstRate: tax.gstRate, hsn: tax.hsn }; });
      var t = PP.Trade.totals(lines);
      var d = Object.assign({ id: PP.uid(kind === 'sale' ? 'sal' : 'pur'), number: PP.nextNumber(K.prefix, date, K.coll, 'number'), date: date, partyId: partyId, lines: lines,
        taxable: t.taxable, gst: t.gst, total: t.total, interState: PP.Gst.isInterState(partyId), paidNow: paid === 'all' ? t.total : paid || 0, mode: paid ? mode : null, bankId: paid ? bankId : null,
        vehicleNo: '', remarks: '', createdAt: at(off, hh, 15), createdBy: 'emp_admin', createdByName: 'Fathima Nazar' }, extra || {});
      DB.insert(K.coll, d); PP.Trade.post(kind, d);
    }
    DB.saveAll('sales', []); DB.saveAll('purchases', []);
    trade('purchase', 12, 11, 'pty13', [['cat_resin|', 1000, 72]], 30000, 'Bank Transfer', 'bank_fed', { billNo: 'MRC/2412', billDate: day(12), vehicleNo: 'KL 07 CK 4410', remarks: 'PF resin, 4 drums' });
    trade('purchase', 6, 10, 'pty12', [[PP.Production.lineKey({ subcategoryId: 'sub_veneer_face' }), 6400, 3.1]], 0, null, null, { billNo: 'SDV-889', billDate: day(6), vehicleNo: 'KL 44 A 2210' });
    trade('sale', 10, 16, 'pty7', [[ply('sub_ply_bwr', 'thk_12'), 150, 1250]], 0, null, null, { vehicleNo: 'KL 07 BX 5521', remarks: 'Delivered to Kalamassery godown' });
    trade('sale', 7, 15, 'pty6', [[ply('sub_ply_mr', 'thk_9'), 200, 760]], 100000, 'Bank Transfer', 'bank_sbi', { vehicleNo: 'KL 40 C 8890' });
    trade('sale', 4, 14, 'pty11', [[ply('sub_ply_bwr', 'thk_12'), 80, 1240], [ply('sub_ply_mr', 'thk_18'), 100, 1480]], 0, null, null, { vehicleNo: 'TN 39 BK 4471', remarks: 'Coimbatore, Tamil Nadu' });
    trade('sale', 1, 12, 'pty7', [[ply('sub_ply_mr', 'thk_18'), 60, 1480]], 'all', 'UPI', 'bank_hdfc', { vehicleNo: 'KL 07 BX 5521' });

    /* ---- labours ---- [id, name, phone, department, opening, openingType] */
    DB.saveAll('labours', [
      ['lab1', 'Raju P. K.', '9847501001', 'dep_peel', 3000, 'Advance'],
      ['lab2', 'Sunil Kumar', '9746501002', 'dep_peel', 0, 'Advance'],
      ['lab3', 'Babu Joseph', '9895501003', 'dep_press', 1800, 'Wages due'],
      ['lab4', 'Abdul Salam', '9562501004', 'dep_press', 0, 'Advance'],
      ['lab5', 'Manoj T. R.', '8547501005', 'dep_dryer', 5000, 'Advance'],
      ['lab6', 'Santhosh V.', '9447501006', 'dep_dryer', 0, 'Advance'],
      ['lab7', 'Shajahan M.', '9846501007', 'dep_driver', 2500, 'Wages due'],
      ['lab8', 'Bimal Raj', '9061501008', 'dep_driver', 0, 'Advance']
    ].map(function (l) {
      return { id: l[0], name: l[1], phone: l[2], departmentId: l[3], openingBalance: l[4], openingType: l[5], openingDate: fyStart, status: 'Active' };
    }));
    DB.saveAll('labourEntries', []);
    function lw(off, type, lab, o) {
      var date = day(off);
      var prefix = PP.LABOUR_ENTRY_TYPES[type].prefix;
      var w = Object.assign({ id: PP.uid('lw'), number: PP.nextNumber(prefix, date, 'labourEntries', 'number'), date: date, type: type, labourId: lab,
        mode: 'Cash', bankId: null, createdAt: at(off, 18, 30), createdBy: 'emp_admin' }, o);
      DB.insert('labourEntries', w);
      PP.Ledger.postLabourEntry(w);
    }
    var week = 'Week ending ' + PP.fmt.date(day(7));
    lw(9, 'Advance', 'lab2', { amount: 2000, description: 'Medical need' });
    lw(7, 'Wages', 'lab1', { period: week, gross: 5400, recovery: 1500, paid: 3900 });
    lw(7, 'Wages', 'lab2', { period: week, gross: 5100, recovery: 1000, paid: 4100 });
    lw(7, 'Wages', 'lab3', { period: week, gross: 5700, recovery: 0, paid: 5700 });
    lw(7, 'Wages', 'lab4', { period: week, gross: 5700, recovery: 0, paid: 5700 });
    lw(7, 'Wages', 'lab5', { period: week, gross: 4800, recovery: 2000, paid: 2800 });
    lw(7, 'Wages', 'lab6', { period: week, gross: 4800, recovery: 0, paid: 4000 });
    lw(7, 'Wages', 'lab7', { period: week, gross: 6300, recovery: 0, paid: 6300, mode: 'UPI', bankId: 'bank_hdfc' });
    lw(7, 'Wages', 'lab8', { period: week, gross: 6000, recovery: 0, paid: 6000, mode: 'UPI', bankId: 'bank_hdfc' });
    lw(4, 'Advance', 'lab4', { amount: 3000, description: 'Festival advance' });
    lw(3, 'Settlement', 'lab3', { amount: 1800, description: 'Old wages balance' });
    lw(2, 'Advance', 'lab8', { amount: 1500, description: '' });
    lw(1, 'Settlement', 'lab6', { amount: 800, description: 'Balance of last week' });

    /* ---- log yard: BOM ratio history, one closed check (rubber) and one waiting for the owner (jungle) ---- */
    DB.update('veneerBoms', 'vbom_face', { versions: [{ from: '2000-01-01', sqftPerTon: 9000, note: 'Starting ratio' }] });
    DB.update('veneerBoms', 'vbom_core', { versions: [{ from: '2000-01-01', sqftPerTon: 3200, note: 'Starting ratio' }, { from: day(20), sqftPerTon: 3000, by: 'Anil Varghese', note: 'Edited by hand' }] });
    DB.saveAll('yardChecks', []);
    var owner = { id: 'emp_owner', name: 'Anil Varghese' };
    function yard(woodSub, off, shortKg, hour, remarks, extra) {
      var key = PP.Stock.key('cat_wood', woodSub), date = day(off);
      var sys = PP.Stock.balance(key, PP.Yard.addDays(date, 1));
      if (sys <= shortKg + 1000) return null;
      var est = Math.round((sys - shortKg) / 100) * 100;
      return DB.insert('yardChecks', $.extend({ key: key, date: date, estimatedKg: est, remarks: remarks, status: 'Pending',
        number: PP.nextNumber('YRD', date, 'yardChecks', 'number'), createdAt: at(off, hour, 30), createdBy: 'emp_admin', createdByName: 'Fathima Nazar' }, extra || {}));
    }
    var y1 = yard('sub_wood_rubber', 6, -400, 17, 'First count. Counted from the gate side');
    if (y1) { PP.Yard.close(y1, 'kept', {}, owner); DB.update('yardChecks', y1.id, { closedAt: at(6, 19, 0) }); }
    yard('sub_wood_jungle', 0, 250, 16, 'Back rows thinner than expected');
  }

  /* ---------------------------------------------------------------
     Second own company: separate books, sharing the same masters
     --------------------------------------------------------------- */
  function seedSecond() {
    var DB = PP.DB;
    var today = PP.today();
    var fyStart = '20' + PP.financialYear(today).slice(0, 2) + '-04-01';
    function day(off) { return PP.addDays(today, -off); }
    function at(off, hh, mm) { var d = new Date(day(off) + 'T00:00:00'); d.setHours(hh, mm || 0, 0, 0); return d.toISOString(); }

    DB.setSetting('cashOpening', 32000);
    DB.setSetting('cashOpeningDate', fyStart);
    DB.saveAll('banks', [
      ['bank2_fed', 'Federal Bank', 'Periyar Veneers & Boards LLP', '16780200001187', 'Vallam', 'FDRL0001678', 410000],
      ['bank2_kgb', 'Kerala Gramin Bank', 'Periyar Veneers & Boards LLP', '40512101004455', 'Perumbavoor', 'KLGB0040512', 125000]
    ].map(function (b) {
      return { id: b[0], bankName: b[1], accountName: b[2], accountNumber: b[3], branch: b[4], ifsc: b[5], openingBalance: b[6], openingDate: fyStart, status: 'Active' };
    }));
    // this company's opening balances with shared parties
    [['pty1', 12000, 'Payable'], ['pty12', 18000, 'Payable'], ['pty6', 35000, 'Receivable'], ['pty9', 22000, 'Payable']].forEach(function (o) {
      DB.update('parties', o[0], { openingBalance: o[1], openingType: o[2], openingDate: fyStart });
    });

    // [daysAgo, hour, company, category, sub, party, vehicle, union, gross, tare, charge, mode, deduction, rate, union, tea]
    [
      [6, 10, 'co_pvb', 'cat_wood', 'rubber', 'pty12', 'veh2', 'un_citu', 18640, 7920, 150, 'Cash', 160, 7.3, 1100, 150],
      [4, 11, 'co_pvb', 'cat_waste', 'murik', 'pty1', 'veh5', 'un_bms', 9840, 5120, 120, 'Cash', 0, 2.5, 0, 0],
      [3, 15, 'co_mal', 'cat_ply', null, 'pty6', 'veh4', 'un_intuc', 7210, 3480, 100, 'Cash', 0, 0, 0, 0],
      [1, 9, 'co_pvb', 'cat_wood', 'panji', 'pty9', 'veh8', 'un_aituc', 21230, 8840, 150, 'Party', 220, 6.6, 1300, 150],
      [0, 9, 'co_pvb', 'cat_unsize', 'jungle', 'pty1', 'veh10', 'un_citu', 12960, 7980, 120, 'Cash', 0, 4.5, 0, 0],
      [0, 13, 'co_own', 'cat_wood', 'rubber', 'pty4', 'veh7', 'un_stu', 15420, 6880, 120, 'Cash', 0, 0, 0, 0]
    ].forEach(function (s) {
      var date = day(s[0]), scenario = PP.slipScenario(s[2], s[3]);
      var slip = {
        id: PP.uid('slp'), slipNo: PP.nextNumber('WB', date, 'slips', 'slipNo'), createdAt: at(s[0], s[1], 20), date: date,
        createdBy: 'emp_wb2', createdByName: 'Ramesh Kumar',
        companyId: s[2], categoryId: s[3], subcategoryId: s[4] ? 'sub_' + s[3].slice(4) + '_' + s[4] : null,
        unionId: s[7], partyId: s[5], vehicleId: s[6], gross: s[8], tare: s[9], net: s[8] - s[9], charge: s[10], chargeMode: s[11],
        scenario: scenario, deduction: scenario === 'WOOD' ? s[12] : 0, rate: scenario ? s[13] : 0,
        unionCharge: scenario === 'WOOD' ? s[14] : 0, teaCharge: scenario === 'WOOD' ? s[15] : 0,
        remarks: s[2] === 'co_own' ? 'Load for sister company — weighment only' : '', status: 'Active', sample: true,
        images: { front: true, back: true, gross: true, tare: true }
      };
      // slip.companyId = the company the load is for; slip.books (set by DB.insert) = whose books it sits in
      slip.netRate = PP.calcNetRate(scenario, slip);
      var pty = DB.get('parties', s[5]);
      var tax = PP.itemTax(slip.categoryId, slip.subcategoryId);
      slip.hsn = tax.hsn;
      slip.gstRate = scenario && pty.gstin ? tax.gstRate : 0;
      slip.taxable = scenario ? PP.Gst.slipTaxable(scenario, slip) : 0;
      slip.gstAmount = PP.round2(slip.taxable * slip.gstRate / 100);
      slip.totalPayable = PP.round2(slip.netRate + slip.gstAmount);
      slip.chargeGstRate = 18;
      slip.chargeGst = PP.Gst.splitInclusive(slip.charge, 18).gst;
      var saved = DB.insert('slips', slip);
      PP.Ledger.postSlip(saved);
    });

    function voucher(kind, prefix, off, party, amount, mode, bank, ref, desc) {
      var date = day(off);
      var v = { id: PP.uid(kind.slice(0, 3)), number: PP.nextNumber(prefix, date, kind + 's', 'number'), date: date, partyId: party, amount: amount, mode: mode,
        bankId: PP.modeNeedsBank(mode) ? bank : null, reference: ref, description: desc, createdAt: at(off, 13, 5), createdBy: 'emp_admin' };
      DB.insert(kind + 's', v);
      PP.Ledger.postVoucher(kind, v);
    }
    voucher('payment', 'PAY', 5, 'pty12', 40000, 'Bank Transfer', 'bank2_fed', 'NEFT/FDRL/55102', 'Face veneer logs');
    voucher('payment', 'PAY', 1, 'pty1', 12000, 'Cash', null, '', 'Opening balance cleared');
    voucher('receipt', 'RCT', 6, 'pty6', 35000, 'Cheque', 'bank2_kgb', 'CHQ 210567', 'Against opening balance');
    voucher('receipt', 'RCT', 2, 'pty5', 8000, 'UPI', 'bank2_fed', 'UPI 7712045501', 'Veneer sale balance');

    function ie(kind, off, head, party, amount, mode, bank, desc, gstRate) {
      var date = day(off);
      var r = { id: PP.uid(kind.slice(0, 3)), kind: kind, number: PP.nextNumber(kind === 'income' ? 'INC' : 'EXP', date, 'incomeExpenses', 'number'),
        date: date, head: head, partyId: party, amount: amount, gstRate: gstRate || 0, gstAmount: PP.round2(amount * (gstRate || 0) / 100),
        mode: mode, bankId: PP.modeNeedsBank(mode) ? bank : null, description: desc, createdAt: at(off, 17, 20), createdBy: 'emp_admin' };
      DB.insert('incomeExpenses', r);
      PP.Ledger.postIncomeExpense(r);
    }
    ie('income', 5, 'Plywood Sales', 'pty7', 96500, 'Bank Transfer', 'bank2_fed', 'Face veneer sheets – 1,800 sq m', 18);
    ie('income', 2, 'Plywood Sales', 'pty11', 74200, 'Bank Transfer', 'bank2_fed', 'Core veneer – 2 loads', 18);
    ie('expense', 6, 'Electricity', null, 21450, 'Bank Transfer', 'bank2_kgb', 'KSEB bill – dryer line');
    ie('expense', 3, 'Diesel & Fuel', null, 6800, 'Cash', null, 'Boiler fuel and loader diesel');
    ie('expense', 0, 'Tea & Refreshments', null, 380, 'Cash', null, 'Tea for staff');

    DB.saveAll('labours', [
      ['lab21', 'Joby Mathew', '9847502001', 'dep_peel', 1500, 'Advance'],
      ['lab22', 'Rafeeq K. A.', '9746502002', 'dep_dryer', 0, 'Advance'],
      ['lab23', 'Vineeth Kumar', '9895502003', 'dep_driver', 1200, 'Wages due']
    ].map(function (l) { return { id: l[0], name: l[1], phone: l[2], departmentId: l[3], openingBalance: l[4], openingType: l[5], openingDate: fyStart, status: 'Active' }; }));
    function lw(off, type, lab, o) {
      var date = day(off);
      var w = Object.assign({ id: PP.uid('lw'), number: PP.nextNumber(PP.LABOUR_ENTRY_TYPES[type].prefix, date, 'labourEntries', 'number'), date: date, type: type, labourId: lab,
        mode: 'Cash', bankId: null, createdAt: at(off, 18, 30), createdBy: 'emp_admin' }, o);
      DB.insert('labourEntries', w);
      PP.Ledger.postLabourEntry(w);
    }
    var week = 'Week ending ' + PP.fmt.date(day(7));
    lw(7, 'Wages', 'lab21', { period: week, gross: 5200, recovery: 1000, paid: 4200 });
    lw(7, 'Wages', 'lab22', { period: week, gross: 4900, recovery: 0, paid: 4900 });
    lw(7, 'Wages', 'lab23', { period: week, gross: 6100, recovery: 0, paid: 6100, mode: 'UPI', bankId: 'bank2_fed' });
    lw(2, 'Advance', 'lab22', { amount: 1500, description: 'School fees' });

    function adj(dir, cat, sub, qty, reason, remarks, rate, off) {
      var date = off === undefined ? fyStart : day(off);
      var a = { id: PP.uid('adj'), number: PP.nextNumber('STK', date, 'stockAdjustments', 'number'), date: date, direction: dir,
        categoryId: cat, subcategoryId: sub ? 'sub_' + cat.slice(4) + '_' + sub : null, qty: qty, rate: rate || 0, reason: reason, remarks: remarks,
        createdAt: off === undefined ? fyStart + 'T09:00:00.000Z' : at(off, 18, 0), createdBy: 'emp_admin', createdByName: 'Fathima Nazar' };
      DB.insert('stockAdjustments', a);
      PP.Stock.postAdjustment(a);
    }
    adj('In', 'cat_wood', 'rubber', 7400, 'Opening stock', 'Yard count on 1 April', 7.1);
    adj('In', 'cat_wood', 'panji', 5200, 'Opening stock', 'Yard count on 1 April', 6.4);
    adj('Out', 'cat_wood', 'rubber', 9000, 'Issued to production', 'Rotary peeler', 2);
  }
})(window.PP);
