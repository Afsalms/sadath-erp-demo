/* ==========================================================================
   PlywoodPro – ledger.js
   Accounting engine shared by Weighbridge and Accounts.

   Every money-affecting document (weighing slip, payment, receipt, manual
   income / expense) posts one or more rows into the `ledger` collection.
   Each row keeps sourceType + sourceId, so:
     • re-saving a document replaces its rows (no duplicates),
     • every row is traceable back to the document that created it,
     • deleting / voiding a document removes exactly its rows.

   Debit / Credit convention (used everywhere in the app):
     • Party statement — against the party's account.
         Debit  = party owes us more / we paid them   (payments, charges on account)
         Credit = we owe party more / they paid us    (purchase payables, receipts)
         Balance > 0 → Receivable (Dr), Balance < 0 → Payable (Cr)
     • Day book — against the account named in the row's "Account" column.
     • Cash & bank — deposits increase, withdrawals decrease the balance.
   ========================================================================== */
window.PP = window.PP || {};

(function (PP) {
  'use strict';

  var DB = PP.DB;

  PP.ENTRY_TYPES = {
    WB_INCOME: { label: 'Weighbridge Income', cls: 'info' },
    PURCHASE: { label: 'Purchase Payable', cls: 'warning' },
    SALES: { label: 'Sales', cls: 'success' },
    PAYMENT: { label: 'Payment', cls: 'danger' },
    RECEIPT: { label: 'Receipt', cls: 'success' },
    INCOME: { label: 'Income', cls: 'primary' },
    EXPENSE: { label: 'Expense', cls: 'secondary' },
    WAGES: { label: 'Wages', cls: 'secondary' },
    ADVANCE: { label: 'Labour Advance', cls: 'warning' },
    WAGE_PAYMENT: { label: 'Wages Paid (dues)', cls: 'danger' }
  };
  /* GST rates come from the GST Rates master (collection `gstRates`).
     Documents store the numeric rate, so editing the master never changes saved entries. */
  PP.DEFAULT_GST_RATES = [
    { id: 'gst_0', name: 'Nil / Exempt', rate: 0, hsn: '', description: 'No GST — unregistered suppliers, exempt items', system: true },
    { id: 'gst_5', name: 'GST 5%', rate: 5, hsn: '4401', description: 'Wood waste, sawdust, fuel wood', system: true },
    { id: 'gst_12', name: 'GST 12%', rate: 12, hsn: '', description: '', system: true },
    { id: 'gst_18', name: 'GST 18%', rate: 18, hsn: '4403 / 4412 / 9973', description: 'Wood in rough, plywood, weighment services', system: true },
    { id: 'gst_28', name: 'GST 28%', rate: 28, hsn: '', description: '', system: true }
  ];
  PP.ensureGstRates = function () {
    if (localStorage.getItem('pp_gstRates') === null) {
      DB.saveAll('gstRates', PP.DEFAULT_GST_RATES.map(function (r) { return Object.assign({ status: 'Active' }, r); }));
    }
  };
  /** Active rates as select options; `include` keeps a saved (possibly inactive) rate selectable. */
  PP.gstRateOptions = function (include, suffix) {
    PP.ensureGstRates();
    var list = DB.all('gstRates').filter(function (r) { return r.status === 'Active' || Number(r.rate) === Number(include); })
      .sort(function (a, b) { return a.rate - b.rate; });
    if (include !== undefined && include !== null && include !== '' && !list.some(function (r) { return Number(r.rate) === Number(include); })) {
      list.push({ rate: Number(include), name: include + '% (not in master)' });
    }
    return list.map(function (r) {
      return { value: String(r.rate), label: r.name + (r.name.indexOf(r.rate + '%') === -1 ? ' (' + r.rate + '%)' : '') + (r.status === 'Inactive' ? ' — inactive' : '') + (suffix || '') };
    });
  };
  /* HSN + GST per item: a category sets the defaults; each subcategory follows
     them unless it has its own value (sub.ownHsn / sub.ownGst). */
  PP.DEFAULT_HSN = { WOOD: '4403', UNSIZE: '4403', WASTE: '4401', CORE: '4408', VENEER: '4408', PLYWOOD: '4412', RESIN: '3909', CHEMICAL: '2912' };
  /** System categories added after the first release are created for existing data. */
  PP.ensureSystemCategories = function () {
    var cats = DB.all('categories');
    if (!cats.length) return;
    if (!cats.some(function (c) { return c.code === 'VENEER'; })) {
      DB.insert('categories', { id: 'cat_veneer', name: 'Veneer', code: 'VENEER', gstRate: 18, hsn: PP.DEFAULT_HSN.VENEER, system: true, status: 'Active', sort: 4.5 });
    }
  };
  /** When any own company makes resin: a Chemicals category (kg) with Formalin and Powder. */
  PP.ensureChemicals = function () {
    if (!DB.all('categories').length) return;
    var needed = PP.Company.all().some(function (c) { return PP.Company.has('resin', c); });
    if (!needed || DB.all('categories').some(function (c) { return c.code === 'CHEMICAL'; })) return;
    DB.insert('categories', { id: 'cat_chem', name: 'Chemicals', code: 'CHEMICAL', gstRate: 18, hsn: PP.DEFAULT_HSN.CHEMICAL, system: true, status: 'Active', sort: 7.5 });
    [['formalin', 'Formalin', '2912'], ['powder', 'Powder', '']].forEach(function (x) {
      if (!DB.get('subcategories', 'sub_chem_' + x[0])) DB.insert('subcategories', { id: 'sub_chem_' + x[0], categoryId: 'cat_chem', name: x[1], status: 'Active', ownHsn: false, ownGst: false });
    });
  };
  PP.ensureHsn = function () {
    DB.all('categories').forEach(function (c) {
      if (c.hsn === undefined) DB.update('categories', c.id, { hsn: PP.DEFAULT_HSN[c.code] || '' });
    });
  };
  PP.itemTax = function (catId, subId) {
    var c = DB.get('categories', catId) || {}, s = DB.get('subcategories', subId);
    var ownHsn = !!(s && s.ownHsn), ownGst = !!(s && s.ownGst);
    return {
      hsn: ownHsn ? s.hsn || '' : c.hsn || '',
      gstRate: Number(ownGst ? s.gstRate : c.gstRate) || 0,
      hsnFrom: ownHsn ? 'subcategory' : 'category',
      gstFrom: ownGst ? 'subcategory' : 'category'
    };
  };

  /** Where a rate is used — blocks deleting it or changing its percentage. */
  PP.gstRateUsage = function (rate) {
    rate = Number(rate);
    var n = 0;
    DB.all('categories').forEach(function (c) { if (Number(c.gstRate) === rate) n++; });
    DB.all('subcategories').forEach(function (s) { if (s.ownGst && Number(s.gstRate) === rate) n++; });
    DB.all('slips').forEach(function (s) { if ((s.gstAmount && Number(s.gstRate) === rate) || (s.chargeGst && Number(s.chargeGstRate) === rate)) n++; });
    DB.all('incomeExpenses').forEach(function (r) { if (r.gstAmount && Number(r.gstRate) === rate) n++; });
    if (Number(DB.setting('wbGstRate', 18)) === rate) n++;
    return n;
  };
  PP.LABOUR_ENTRY_TYPES = {
    Wages: { label: 'Wages', prefix: 'WG' },
    Advance: { label: 'Advance', prefix: 'ADV' },
    Settlement: { label: 'Pay pending wages', prefix: 'WG' }
  };

  /* ----- GST helpers ----- */
  PP.Gst = {
    ownCompany: function () { return PP.Company.current(); },
    registered: function () { return !!PP.Gst.ownCompany().gstin; },
    ownState: function () { var g = PP.Gst.ownCompany().gstin; return g ? g.slice(0, 2) : '32'; },
    wbRate: function () { return PP.Gst.registered() ? Number(DB.setting('wbGstRate', 18)) : 0; },
    /** Split a GST-inclusive amount into taxable value + tax. */
    splitInclusive: function (amount, rate) {
      amount = PP.round2(amount); rate = Number(rate) || 0;
      var taxable = PP.round2(amount / (1 + rate / 100));
      return { taxable: taxable, gst: PP.round2(amount - taxable) };
    },
    /** Interstate when the party's GSTIN state differs from ours. */
    isInterState: function (partyId) {
      var p = DB.get('parties', partyId);
      return !!(p && p.gstin && p.gstin.slice(0, 2) !== PP.Gst.ownState());
    },
    /** GST on a purchase slip: taxable value is the goods value before union/tea deductions. */
    slipTaxable: function (scenario, s) {
      var net = Number(s.net) || 0, rate = Number(s.rate) || 0;
      if (scenario === 'WOOD') return PP.round2((net - (Number(s.deduction) || 0)) * rate);
      if (scenario) return PP.round2(net * rate);
      return 0;
    }
  };
  PP.WB_INCOME_HEAD = 'Income From Weighbridge';
  PP.PAYMENT_MODES = ['Cash', 'Bank Transfer', 'UPI', 'Cheque'];
  PP.modeNeedsBank = function (mode) { return !!mode && mode !== 'Cash'; };

  /** Purchase scenarios: own company + one of these category codes. */
  PP.PURCHASE_SCENARIOS = {
    WOOD: { label: 'Wood', formula: '(Net Weight − Deduction) × Rate − Union Charge', extended: true },
    WASTE: { label: 'Waste', formula: 'Net Weight × Rate', extended: false },
    UNSIZE: { label: 'Unsize', formula: 'Net Weight × Rate', extended: false }
  };
  PP.slipScenario = function (companyId, categoryId) {
    var co = DB.get('companies', companyId), cat = DB.get('categories', categoryId);
    // a purchase only when the load is for the company whose books are selected
    if (!co || !cat || !co.isOwn || co.id !== PP.Company.id()) return null;
    return PP.PURCHASE_SCENARIOS[cat.code] ? cat.code : null;
  };
  PP.calcNetRate = function (scenario, s) {
    var net = Number(s.net) || 0, rate = Number(s.rate) || 0;
    if (scenario === 'WOOD') {
      // tea is our own cash expense, not cut from the supplier
      return PP.round2((net - (Number(s.deduction) || 0)) * rate - (Number(s.unionCharge) || 0));
    }
    if (scenario === 'WASTE' || scenario === 'UNSIZE') return PP.round2(net * rate);
    return 0;
  };

  function entry(base) {
    return Object.assign({
      id: PP.uid('led'), debit: 0, credit: 0, partyDebit: 0, partyCredit: 0,
      cashDelta: 0, bankId: null, partyId: null, mode: null,
      labourId: null, labourDebit: 0, labourCredit: 0,
      plAmount: 0,             // amount that counts in Profit & Loss (excludes GST)
      taxable: 0, gst: 0, gstRate: 0, gstDir: null // 'output' (on income) | 'input' (on purchases/expenses)
    }, base);
  }

  var Ledger = {
    all: function () { return DB.all('ledger'); },
    bySource: function (type, id) {
      return DB.where('ledger', function (e) { return e.sourceType === type && e.sourceId === id; });
    },
    /** Replace all rows for a source document. */
    post: function (sourceType, sourceId, rows) {
      var keep = DB.all('ledger').filter(function (e) { return !(e.sourceType === sourceType && e.sourceId === sourceId); });
      rows.forEach(function (r) { r.sourceType = sourceType; r.sourceId = sourceId; keep.push(r); });
      DB.saveAll('ledger', keep);
    },
    unpost: function (sourceType, sourceId) { Ledger.post(sourceType, sourceId, []); },

    /* ----- weighing slip ----- */
    slipRows: function (slip) {
      if (slip.status === 'Void' || slip.status === 'Draft') return [];
      var rows = [];
      var veh = DB.get('vehicles', slip.vehicleId) || {};
      var cat = DB.get('categories', slip.categoryId) || {};
      var sub = DB.get('subcategories', slip.subcategoryId);
      var catLabel = cat.name + (sub ? ' (' + sub.name + ')' : '');
      var charge = PP.round2(slip.charge);
      if (charge > 0) {
        var onAccount = slip.chargeMode === 'Party';
        rows.push(entry({
          date: slip.date, ts: slip.createdAt, ref: slip.slipNo, type: 'WB_INCOME',
          partyId: slip.partyId, account: PP.WB_INCOME_HEAD,
          description: 'Weighbridge charge · ' + (veh.number || '') + ' · ' + PP.fmt.kg(slip.net) +
            (onAccount ? ' · added to party account' : ' · collected in cash'),
          credit: charge,
          partyDebit: onAccount ? charge : 0,
          cashDelta: onAccount ? 0 : charge,
          mode: onAccount ? 'On account' : 'Cash',
          plAmount: PP.round2(charge - (slip.chargeGst || 0)), taxable: PP.round2(charge - (slip.chargeGst || 0)),
          gst: PP.round2(slip.chargeGst || 0), gstRate: slip.chargeGstRate || 0, gstDir: slip.chargeGst ? 'output' : null
        }));
      }
      var payable = PP.round2((Number(slip.netRate) || 0) + (Number(slip.gstAmount) || 0));
      if (slip.scenario && payable > 0) {
        var desc = catLabel + ' purchase · ' + PP.fmt.kg(slip.net);
        if (slip.scenario === 'WOOD' && Number(slip.deduction)) desc += ' − ' + PP.fmt.kg(slip.deduction) + ' deduction';
        desc += ' @ ' + PP.fmt.money(slip.rate) + '/kg';
        if (slip.scenario === 'WOOD' && Number(slip.unionCharge)) desc += ' less union ' + PP.fmt.money(slip.unionCharge);
        if (slip.gstAmount) desc += ' + GST ' + slip.gstRate + '% ' + PP.fmt.money(slip.gstAmount);
        rows.push(entry({
          date: slip.date, ts: slip.createdAt, ref: slip.slipNo, type: 'PURCHASE',
          partyId: slip.partyId, account: 'Purchase – ' + PP.PURCHASE_SCENARIOS[slip.scenario].label,
          description: desc, debit: payable, partyCredit: payable, mode: 'On account',
          plAmount: PP.round2(slip.netRate), taxable: PP.round2(slip.taxable || 0), hsn: slip.hsn || '',
          gst: PP.round2(slip.gstAmount || 0), gstRate: slip.gstRate || 0, gstDir: slip.gstAmount ? 'input' : null
        }));
      }
      var tea = PP.round2(Number(slip.teaCharge) || 0);
      if (slip.scenario === 'WOOD' && tea > 0) {
        rows.push(entry({
          date: slip.date, ts: slip.createdAt + 'z', ref: slip.slipNo, type: 'EXPENSE', partyId: slip.partyId, account: 'Tea Expense',
          description: 'Tea paid in cash · ' + (veh.number || '') + ' · ' + catLabel, debit: tea, cashDelta: -tea, mode: 'Cash', plAmount: tea
        }));
      }
      return rows;
    },
    postSlip: function (slip) {
      Ledger.post('slip', slip.id, Ledger.slipRows(slip));
      if (PP.Stock) PP.Stock.postSlip(slip); // own-company Wood/Unsize/Waste → stock in
    },

    /* ----- payment (money out to party) / receipt (money in from party) ----- */
    postVoucher: function (kind, v) {
      var party = DB.get('parties', v.partyId) || {};
      var amt = PP.round2(v.amount);
      var isPay = kind === 'payment';
      var bank = PP.modeNeedsBank(v.mode) ? DB.get('banks', v.bankId) : null;
      Ledger.post(kind, v.id, [entry({
        date: v.date, ts: v.date + 'T' + (v.createdAt || '').slice(11, 19), ref: v.number,
        type: isPay ? 'PAYMENT' : 'RECEIPT', partyId: v.partyId,
        account: party.name || 'Party',
        description: (isPay ? 'Paid to ' : 'Received from ') + (party.name || '') + ' by ' + v.mode +
          (bank ? ' (' + bank.bankName + ')' : '') + (v.reference ? ' · Ref ' + v.reference : '') + (v.description ? ' · ' + v.description : ''),
        debit: isPay ? amt : 0, credit: isPay ? 0 : amt,
        partyDebit: isPay ? amt : 0, partyCredit: isPay ? 0 : amt,
        cashDelta: isPay ? -amt : amt, bankId: bank ? bank.id : null, mode: v.mode
      })]);
    },

    /* ----- manual income / expense (cash or bank; party is a tag only) ----- */
    postIncomeExpense: function (r) {
      var isInc = r.kind === 'income';
      var taxable = PP.round2(r.amount);
      var gst = PP.round2(r.gstAmount || 0);
      var amt = PP.round2(taxable + gst);
      var bank = PP.modeNeedsBank(r.mode) ? DB.get('banks', r.bankId) : null;
      Ledger.post(r.kind, r.id, [entry({
        date: r.date, ts: r.date + 'T' + (r.createdAt || '').slice(11, 19), ref: r.number,
        type: isInc ? 'INCOME' : 'EXPENSE', partyId: r.partyId || null, account: r.head,
        description: (r.description || r.head) + ' · ' + r.mode + (bank ? ' (' + bank.bankName + ')' : '') + (gst ? ' · incl. GST ' + r.gstRate + '%' : ''),
        debit: isInc ? 0 : amt, credit: isInc ? amt : 0,
        cashDelta: isInc ? amt : -amt, bankId: bank ? bank.id : null, mode: r.mode,
        plAmount: taxable, taxable: taxable, gst: gst, gstRate: r.gstRate || 0, gstDir: gst ? (isInc ? 'output' : 'input') : null
      })]);
    },

    /* ----- labour: wages earned / advances / paying pending wages -----
       Labour balance > 0 → advance outstanding (labour owes us)
       Labour balance < 0 → wages payable to the labour */
    postLabourEntry: function (w) {
      var lab = DB.get('labours', w.labourId) || {};
      var bank = PP.modeNeedsBank(w.mode) ? DB.get('banks', w.bankId) : null;
      var via = w.mode + (bank ? ' (' + bank.bankName + ')' : '');
      var base = { date: w.date, ts: w.date + 'T' + (w.createdAt || '').slice(11, 19), ref: w.number, labourId: w.labourId,
        bankId: bank ? bank.id : null, mode: w.mode };
      var row;
      if (w.type === 'Wages') {
        var gross = PP.round2(w.gross), paid = PP.round2(w.paid);
        row = entry(Object.assign(base, {
          type: 'WAGES', account: 'Salaries & Wages',
          description: 'Wages · ' + lab.name + (w.period ? ' · ' + w.period : '') + ' · gross ' + PP.fmt.money(gross) +
            (w.recovery ? ' − advance ' + PP.fmt.money(w.recovery) : '') + ' · paid ' + PP.fmt.money(paid) + (paid ? ' by ' + via : ''),
          debit: gross, cashDelta: -paid, labourCredit: gross, labourDebit: paid, plAmount: gross
        }));
      } else {
        var amt = PP.round2(w.amount);
        var adv = w.type === 'Advance';
        row = entry(Object.assign(base, {
          type: adv ? 'ADVANCE' : 'WAGE_PAYMENT', account: adv ? 'Labour Advance' : 'Wages Payable',
          description: (adv ? 'Advance to ' : 'Pending wages paid to ') + lab.name + ' by ' + via + (w.description ? ' · ' + w.description : ''),
          debit: amt, cashDelta: -amt, labourDebit: amt
        }));
      }
      Ledger.post('labour', w.id, [row]);
    },
    labourOpening: function (l) {
      var amt = PP.round2(l.openingBalance);
      return l.openingType === 'Wages due' ? -amt : amt;
    },
    labourEntries: function (labourId) {
      return DB.where('ledger', function (e) { return e.labourId === labourId && (e.labourDebit || e.labourCredit); }).sort(Ledger.byTime);
    },
    labourBalance: function (labourId) {
      var l = DB.get('labours', labourId);
      if (!l) return 0;
      return PP.round2(Ledger.labourEntries(labourId).reduce(function (s, e) { return s + e.labourDebit - e.labourCredit; }, Ledger.labourOpening(l)));
    },
    labourTotals: function () {
      var adv = 0, due = 0;
      DB.all('labours').forEach(function (l) { var b = Ledger.labourBalance(l.id); if (b > 0) adv += b; else due -= b; });
      return { advance: PP.round2(adv), due: PP.round2(due) };
    },
    /** Output GST − input GST up to a date (positive = payable to government). */
    gstNet: function () {
      return PP.round2(DB.all('ledger').reduce(function (s, e) { return s + (e.gstDir === 'output' ? e.gst : e.gstDir === 'input' ? -e.gst : 0); }, 0));
    },

    /* ----- party balances ----- */
    partyOpening: function (p) {
      var amt = PP.round2(p.openingBalance);
      return p.openingType === 'Payable' ? -amt : amt;
    },
    partyEntries: function (partyId) {
      return DB.where('ledger', function (e) {
        return e.partyId === partyId && (e.partyDebit || e.partyCredit);
      }).sort(Ledger.byTime);
    },
    partyBalance: function (partyId) {
      var p = DB.get('parties', partyId);
      if (!p) return 0;
      return PP.round2(Ledger.partyEntries(partyId).reduce(function (s, e) {
        return s + e.partyDebit - e.partyCredit;
      }, Ledger.partyOpening(p)));
    },
    /** Company position: money + stock + what we are owed − what we owe (shared by dashboard and the Current Position report). */
    netPosition: function () {
      var tot = Ledger.partyTotals(), lab = Ledger.labourTotals(), gstNet = Ledger.gstNet();
      var o = { cash: Ledger.accountBalance(Ledger.CASH), bank: Ledger.totalMoney(null, true), receivable: tot.receivable, payable: tot.payable,
        labourAdvance: lab.advance, wagesDue: lab.due, stock: PP.Stock ? PP.Stock.totalValue() : 0, gstNet: gstNet };
      o.net = PP.round2(o.cash + o.bank + o.receivable + o.labourAdvance + o.stock - o.payable - o.wagesDue - Math.max(0, gstNet) + Math.max(0, -gstNet));
      return o;
    },
    partyTotals: function () {
      var recv = 0, pay = 0;
      DB.all('parties').forEach(function (p) {
        var b = Ledger.partyBalance(p.id);
        if (b > 0) recv += b; else pay += -b;
      });
      return { receivable: PP.round2(recv), payable: PP.round2(pay) };
    },

    /* ----- cash in hand and bank balances ----- */
    CASH: 'CASH',
    cashOpening: function () {
      return { amount: Number(DB.setting('cashOpening', 0)), date: DB.setting('cashOpeningDate', PP.today()) };
    },
    accountOpening: function (accId) {
      if (accId === Ledger.CASH) return Ledger.cashOpening();
      var b = DB.get('banks', accId) || {};
      return { amount: Number(b.openingBalance) || 0, date: b.openingDate };
    },
    accountEntries: function (accId) {
      return DB.where('ledger', function (e) {
        if (!e.cashDelta) return false;
        return accId === Ledger.CASH ? !e.bankId : e.bankId === accId;
      }).sort(Ledger.byTime);
    },
    accountBalance: function (accId, beforeDate) {
      var bal = Ledger.accountOpening(accId).amount;
      Ledger.accountEntries(accId).forEach(function (e) {
        if (!beforeDate || e.date < beforeDate) bal += e.cashDelta;
      });
      return PP.round2(bal);
    },
    /** Combined cash + all bank balance, optionally as at the start of a date. */
    totalMoney: function (beforeDate, onlyBanks) {
      var total = onlyBanks ? 0 : Ledger.accountBalance(Ledger.CASH, beforeDate);
      DB.all('banks').forEach(function (b) { total += Ledger.accountBalance(b.id, beforeDate); });
      return PP.round2(total);
    },

    byTime: function (a, b) {
      return (a.date + (a.ts || '')).localeCompare(b.date + (b.ts || ''));
    },
    /** Link to the screen that owns an entry. */
    sourceLink: function (e) {
      switch (e.sourceType) {
        case 'slip': return 'weighbridge/slip-details.html?id=' + e.sourceId;
        case 'payment': return 'accounts/payments.html?view=' + e.sourceId;
        case 'receipt': return 'accounts/receipts.html?view=' + e.sourceId;
        case 'income': case 'expense': return 'accounts/income-expenses.html?view=' + e.sourceId;
        case 'labour': return 'accounts/income-expenses.html?wview=' + e.sourceId;
        case 'purchase': return 'trade/purchases.html?view=' + e.sourceId;
        case 'sale': return 'trade/sales.html?view=' + e.sourceId;
      }
      return null;
    }
  };

  PP.Ledger = Ledger;

  /* ===================================================================
     SALES & PURCHASE posting
     A document has lines [{key, qty, rate, gstRate, hsn}] and an optional
     amount settled now (paidNow, mode, bankId).
       Purchase: supplier payable + input GST, stock in at taxable value.
       Sale:     customer receivable + output GST, stock out at average cost.
     Lines are grouped by account + HSN + rate into ledger rows, so the GST
     summary and P&L see one row per tax line.
     =================================================================== */
  PP.Trade = {
    KINDS: {
      purchase: { coll: 'purchases', prefix: 'PUR', label: 'Purchase', partyTypes: ['Supplier', 'Both'], page: 'trade/purchases.html' },
      sale: { coll: 'sales', prefix: 'INV', label: 'Sales Invoice', partyTypes: ['Customer', 'Both'], page: 'trade/sales.html' }
    },
    calcLine: function (l) {
      var taxable = PP.round2((Number(l.qty) || 0) * (Number(l.rate) || 0));
      var gst = PP.round2(taxable * (Number(l.gstRate) || 0) / 100);
      return { taxable: taxable, gst: gst, amount: PP.round2(taxable + gst) };
    },
    totals: function (lines) {
      var t = { taxable: 0, gst: 0, total: 0 };
      (lines || []).forEach(function (l) { var c = PP.Trade.calcLine(l); t.taxable += c.taxable; t.gst += c.gst; });
      t.taxable = PP.round2(t.taxable); t.gst = PP.round2(t.gst); t.total = PP.round2(t.taxable + t.gst);
      return t;
    },
    accountFor: function (kind, key) {
      if (kind === 'sale') return 'Plywood Sales';
      var c = DB.get('categories', PP.Stock.parseKey(key).categoryId) || {};
      return 'Purchase – ' + (c.name || 'Material');
    },
    post: function (kind, d) {
      var isSale = kind === 'sale', party = DB.get('parties', d.partyId) || {};
      var ts = d.date + 'T' + (d.createdAt || '').slice(11, 19);
      var groups = {};
      (d.lines || []).forEach(function (l) {
        var acc = PP.Trade.accountFor(kind, l.key), g = acc + '|' + (l.hsn || '') + '|' + (Number(l.gstRate) || 0), c = PP.Trade.calcLine(l);
        if (!groups[g]) groups[g] = { account: acc, hsn: l.hsn || '', gstRate: Number(l.gstRate) || 0, taxable: 0, gst: 0, items: [] };
        groups[g].taxable += c.taxable; groups[g].gst += c.gst;
        groups[g].items.push(PP.Stock.labelOf(l.key).replace(/^[^·]+· /, '') + ' ' + PP.Stock.fmtQty(l.qty, PP.Stock.parseKey(l.key).categoryId));
      });
      var rows = Object.keys(groups).map(function (k) {
        var g = groups[k], taxable = PP.round2(g.taxable), gst = PP.round2(g.gst), amt = PP.round2(taxable + gst);
        var desc = (isSale ? 'Sold to ' : 'Bought from ') + (party.name || '') + ' · ' + g.items.join(', ') +
          (gst ? ' + GST ' + g.gstRate + '%' : '') + (!isSale && d.billNo ? ' · bill ' + d.billNo : '');
        return entry({
          date: d.date, ts: ts, ref: d.number, type: isSale ? 'SALES' : 'PURCHASE', partyId: d.partyId, account: g.account,
          description: desc, debit: isSale ? 0 : amt, credit: isSale ? amt : 0, partyDebit: isSale ? amt : 0, partyCredit: isSale ? 0 : amt,
          mode: 'On account', plAmount: taxable, taxable: taxable, gst: gst, gstRate: g.gstRate, hsn: g.hsn,
          gstDir: gst ? (isSale ? 'output' : 'input') : null
        });
      });
      var paid = PP.round2(d.paidNow || 0);
      if (paid > 0) {
        var bank = PP.modeNeedsBank(d.mode) ? DB.get('banks', d.bankId) : null;
        rows.push(entry({
          date: d.date, ts: ts + 'z', ref: d.number, type: isSale ? 'RECEIPT' : 'PAYMENT', partyId: d.partyId, account: party.name || 'Party',
          description: (isSale ? 'Received with invoice from ' : 'Paid with purchase to ') + (party.name || '') + ' by ' + d.mode + (bank ? ' (' + bank.bankName + ')' : ''),
          debit: isSale ? 0 : paid, credit: isSale ? paid : 0, partyDebit: isSale ? 0 : paid, partyCredit: isSale ? paid : 0,
          cashDelta: isSale ? paid : -paid, bankId: bank ? bank.id : null, mode: d.mode
        }));
      }
      Ledger.post(kind, d.id, rows);
      var S = PP.Stock;
      S.post(kind, d.id, (d.lines || []).map(function (l) {
        var q = Number(l.qty) || 0, c = PP.Trade.calcLine(l);
        return S.row(l.key, isSale
          ? { date: d.date, ts: ts, ref: d.number, kind: 'SALE_OUT', qtyOut: q, costOut: PP.round2(q * S.avgCost(l.key)), partyId: d.partyId, description: 'Sold to ' + (party.name || '') }
          : { date: d.date, ts: ts, ref: d.number, kind: 'PUR_IN', qtyIn: q, value: c.taxable, partyId: d.partyId, description: 'Purchase from ' + (party.name || '') + (d.billNo ? ' · bill ' + d.billNo : '') });
      }));
    },
    unpost: function (kind, id) { Ledger.post(kind, id, []); PP.Stock.post(kind, id, []); }
  };
})(window.PP);
