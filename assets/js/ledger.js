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
    PAYMENT: { label: 'Payment', cls: 'danger' },
    RECEIPT: { label: 'Receipt', cls: 'success' },
    INCOME: { label: 'Income', cls: 'primary' },
    EXPENSE: { label: 'Expense', cls: 'secondary' }
  };
  PP.WB_INCOME_HEAD = 'Income From Weighbridge';
  PP.PAYMENT_MODES = ['Cash', 'Bank Transfer', 'UPI', 'Cheque'];
  PP.modeNeedsBank = function (mode) { return !!mode && mode !== 'Cash'; };

  /** Purchase scenarios: own company + one of these category codes. */
  PP.PURCHASE_SCENARIOS = {
    WOOD: { label: 'Wood', formula: '(Net Weight − Deduction) × Rate − Union Charge − Tea Charge', extended: true },
    WASTE: { label: 'Waste', formula: 'Net Weight × Rate', extended: false },
    UNSIZE: { label: 'Unsize', formula: 'Net Weight × Rate', extended: false }
  };
  PP.slipScenario = function (companyId, categoryId) {
    var co = DB.get('companies', companyId), cat = DB.get('categories', categoryId);
    if (!co || !cat || !co.isOwn) return null;
    return PP.PURCHASE_SCENARIOS[cat.code] ? cat.code : null;
  };
  PP.calcNetRate = function (scenario, s) {
    var net = Number(s.net) || 0, rate = Number(s.rate) || 0;
    if (scenario === 'WOOD') {
      return PP.round2((net - (Number(s.deduction) || 0)) * rate - (Number(s.unionCharge) || 0) - (Number(s.teaCharge) || 0));
    }
    if (scenario === 'WASTE' || scenario === 'UNSIZE') return PP.round2(net * rate);
    return 0;
  };

  function entry(base) {
    return Object.assign({
      id: PP.uid('led'), debit: 0, credit: 0, partyDebit: 0, partyCredit: 0,
      cashDelta: 0, bankId: null, partyId: null, mode: null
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
      if (slip.status === 'Void') return [];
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
          mode: onAccount ? 'On account' : 'Cash'
        }));
      }
      if (slip.scenario && PP.round2(slip.netRate) > 0) {
        var desc = catLabel + ' purchase · ' + PP.fmt.kg(slip.net);
        if (slip.scenario === 'WOOD' && Number(slip.deduction)) desc += ' − ' + PP.fmt.kg(slip.deduction) + ' deduction';
        desc += ' @ ' + PP.fmt.money(slip.rate) + '/kg';
        if (slip.scenario === 'WOOD' && (Number(slip.unionCharge) || Number(slip.teaCharge))) {
          desc += ' less union ' + PP.fmt.money(slip.unionCharge) + ', tea ' + PP.fmt.money(slip.teaCharge);
        }
        rows.push(entry({
          date: slip.date, ts: slip.createdAt, ref: slip.slipNo, type: 'PURCHASE',
          partyId: slip.partyId, account: 'Purchase – ' + PP.PURCHASE_SCENARIOS[slip.scenario].label,
          description: desc, debit: PP.round2(slip.netRate), partyCredit: PP.round2(slip.netRate), mode: 'On account'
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
      var amt = PP.round2(r.amount);
      var bank = PP.modeNeedsBank(r.mode) ? DB.get('banks', r.bankId) : null;
      Ledger.post(r.kind, r.id, [entry({
        date: r.date, ts: r.date + 'T' + (r.createdAt || '').slice(11, 19), ref: r.number,
        type: isInc ? 'INCOME' : 'EXPENSE', partyId: r.partyId || null, account: r.head,
        description: (r.description || r.head) + ' · ' + r.mode + (bank ? ' (' + bank.bankName + ')' : ''),
        debit: isInc ? 0 : amt, credit: isInc ? amt : 0,
        cashDelta: isInc ? amt : -amt, bankId: bank ? bank.id : null, mode: r.mode
      })]);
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
      }
      return null;
    }
  };

  PP.Ledger = Ledger;
})(window.PP);
