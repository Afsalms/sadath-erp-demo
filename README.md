# PlywoodPro – Phase 1 frontend prototype

A working, responsive ERP prototype for a plywood manufacturing and trading company. It covers the weighbridge, master data, party accounts, day book, banks, payments and receipts. It uses plain HTML, Bootstrap 5.3, jQuery 3.7, jQuery Validation 1.21 and Bootstrap Icons. All libraries are bundled in `assets/vendor`, so it also runs offline.

## Run it

Serve the folder over HTTP. IndexedDB, which holds the slip photos, does not work reliably from `file://`.

```bash
cd plywoodpro
python3 -m http.server 8000
# open http://localhost:8000/login.html
```

Demo logins (also shown on the login page as one-tap buttons):

| Role | Username | Password |
|---|---|---|
| Owner | `owner` | `owner123` |
| Admin | `admin` | `admin123` (also `shaji`) |
| Weighbridge User | `weigh` | `weigh123` (also `ramesh`) |

You can reset the sample data from the user menu. Only the Owner sees this option (**Reset demo data**).

## Structure

```
index.html            Dashboard
login.html            Sign in
system.html           Reset demo data (Owner)
masters/              parties, companies, categories, unions, vehicles, employees, roles
weighbridge/          slip-form (create/edit), slips (register), slip-details (view/print)
inventory/            stock (summary), stock-movement (ledger + adjustments)
trade/                sales (plywood invoices), purchases (raw material)
production/           veneer, veneer-bom, plywood, bom (plywood BOM), resin, resin-bom, dryer
accounts/             party-statements, day-book, income-expenses, banks, payments, receipts
assets/css/           style.css (design system), print.css (A4 print rules)
assets/js/
  storage.js          LocalStorage collections, document numbers, IndexedDB image store, simulated scale
  auth.js             Simulated login, permission list, login page
  common.js           Formatting (INR, kg, dates), toasts, table→card component, form fields, CSV
  validation.js       jQuery Validation defaults + rules (phone, vehicle no., IFSC, unique, custom)
  ledger.js           Accounting engine shared by every module
  stock.js            Stock engine + Stock Summary / Stock Movement / Stock Adjustment screens (with average-cost valuation)
  trade.js            Sales and Purchase screens (posting rules are PP.Trade in ledger.js)
  production.js       Plywood / Veneer / Resin BOMs, their production screens and the Dryer Log
  reports.js          Payables & Receivables, Profit & Loss (with chart), GST Summary
  seed.js             Realistic sample data (dates relative to today)
  app.js              Shell: sidebar, top bar, guard, page bootstrap
  masters.js          Config-driven master screens + categories + roles
  weighbridge.js      Slip form, register, details and print
  accounts.js         Statements, day book, income/expense, banks, payments, receipts
  dashboard.js        Dashboard + reset page
```

Each page is a small HTML shell. Its `<body>` sets `data-page`, `data-perm` and `data-nav`, and `app.js` uses these to build the layout, check the permission and start the right module. Add, edit and view screens are separate pages selected by query string (`?action=new`, `?action=edit&id=…`, `?id=…`). No modals are used.

## Multiple own companies

Mark any number of companies as **Own** in Company Master. A company selector in the top bar switches the whole app to that company's books, and every screen, report and print header follows the selected company.

- **Kept separately per company:**
  - weighing slips and slip numbers
  - ledger and day book
  - payments, receipts, income, expenses and wages
  - banks and cash in hand
  - labours
  - stock and stock adjustments
  - GSTIN, P&L, GST and outstanding reports
- **Shared by all companies:** parties, vehicles, unions, categories, GST rates, departments, supplier and customer categories, employees and roles.
- **Party opening balances:** each party has a separate opening balance per company, stored in `party.openings[companyId]`. The party form edits the opening for the company that is selected.
- **Purchases between companies:** a slip is a purchase only when the load is for the selected company. A load for a sister own company is a weighment only in the current books.
- **Company access:** each employee has either **All companies** (which includes own companies added later) or **Selected companies** (tick boxes in Employee Master). Owners always see every company. The top-bar switcher only lists the companies an employee may open. Someone with one company sees its name and no dropdown. Login is refused if no company is assigned.
- **Separate numbers:** each own company has a **document code** (e.g. PPL, PVB) that goes in front of every number it issues, such as PPL/WB/26-27/0001 and PVB/PAY/26-27/0003. Counters run separately per company.
- **How it's stored:** scoped records carry `books` = the own company id. `PP.DB` filters by it automatically, and `PP.Company.use(id, fn)` runs code against another company. In the Django build this becomes a `company` foreign key on those models.

## Business rules implemented

- **Own companies:** any number can be active. The company you are working in can't be deactivated, and at least one own company must stay active.
- **Purchase scenarios:** Own company + Wood, Waste or Unsize. The extra fields appear and disappear as the company or category changes.
  - Wood: `(Net − Deduction) × Rate − Union − Tea`
  - Waste / Unsize: `Net × Rate`
- **Validation:** weights cannot be negative, tare must be below gross, the deduction cannot exceed the net weight, and the net rate cannot be negative. All four photos are required, with preview, replace and remove.
- **Posting on save:** every slip posts *Income From Weighbridge*. The charge is either paid in cash or added to the party's account. Purchase scenarios also post a payable to the party.
- **Ledger traceability:** each ledger row stores `sourceType` + `sourceId`. Editing a slip replaces its rows, so nothing is duplicated. Deleting a slip marks it **Void** and keeps its number, so numbering has no gaps, and it removes the slip's ledger rows. The delete screen shows exactly what will be reversed.
- **Stock:** saving an own-company Wood, Unsize or Waste slip adds stock for that category and subcategory. Wood counts its accepted weight (net − deduction); Waste and Unsize count net weight. Editing the slip replaces its stock entry, and deleting it or switching it to an external company removes the entry.
- **Sales (plywood only):** invoice with customer, any number of plywood lines (only items in stock, whole sheets), rate per sheet and GST (defaults from the item's HSN/GST; CGST + SGST, or IGST when the customer's GSTIN is from another state). On credit or received now (cash/bank, full or part). Posts the customer receivable, output GST and *Plywood Sales* income, and takes plywood out of stock. Printable A4 tax invoice with amount in words. Number `INV` per company and year.
- **Purchase (raw material):** for everything except plywood (wood, unsize, waste, veneer, resin), e.g. material bought without our weighing slip. Supplier bill no./date and an outside weighbridge slip no. can be recorded. GST defaults to the item rate when the supplier has a GSTIN, else 0. On credit or paid now. Posts the supplier payable, input GST and *Purchase – <category>*, and adds stock at the taxable value. Number `PUR`. A purchase whose stock has already been used cannot be deleted or reduced below what was used.
- **Reports → Current Position:** a new Reports menu group (Current Position, Payables & Receivables, Profit & Loss, GST Summary). Current Position shows customers who owe us beside suppliers we owe (with totals and links to statements), then every raw material by category (quantity, average rate, value, category totals), then stock made in the factory, then the **net balance** with its breakdown. It uses the same calculation as the dashboard (`PP.Ledger.netPosition`). Search and a "show zero balances" switch filter the lists; totals always cover everything. Printable.
- **Veneer production by counting (15 Dec, like the client's veneer counter app):** one entry has one or more **sections**; each section picks **timber**, **thickness** (only thicknesses that have a veneer BOM for that timber) and **log length** (from the BOMs, auto-picked when only one). Rows are pre-filled from the **Veneer Width Master** (24″, 21″, 18″, 15″, 12″, 10″, 9″, 6″ by default; *Other width* adds a row). Each row has a unit (**nos** or a bundle from the **Veneer Bundle Master**, default bundles of 20 and 25) and a count. **Sq ft = sheets × length (in) × width (in) × thickness (mm) ÷ 144** (e.g. 100 × 48 × 24 × 2.5 ÷ 144 = 2,000). Each section shows a subtotal and a summary like the app: total sq ft, log tons (BOM), price/ton (average log rate), sq ft/ton, price/sq ft. Logs go out, and veneer, waste and short core come in, strictly by the BOM (no manual override; differences are caught by the yard stock check). Shared engine: `PP.Production.veneerCalc(sections, date)`. Stored as `production.sections[{veneerBomId, woodSubId, thicknessId, lengthIn, rows[{widthIn, unit, count, sheets, sqft}], sqft, logKg, sqftPerTon}]`.
- **Log yard: veneer BOM history, Yard Stock Check and calibration** (Production → Yard Stock Check; needs the Veneer module). Logs lie in one mixed pile per wood type, so the yard stock is an estimate: received − what the veneer BOM says was used. Each veneer BOM keeps a **ratio history** (sq ft per ton, with the date each ratio starts); a veneer entry uses the ratio in force on its date and old entries are never recalculated. At the end of a period the supervisor records a **yard check** per wood type: period end date, estimated tonnes left and remarks. An estimate above what came into the yard since the last check is refused. The check shows: left at the last check + received − other out − BOM use = should be left; the estimate; the difference in tonnes and ₹ (at the average log rate); a **BOM vs calculated** table (logs used, veneer per ton of logs, logs per 1,000 sq ft, log cost — by the BOM, calculated from the yard, difference and %); days in the period; a warning above 15%. The **owner** (new permission *Approve yard stock checks and change BOM ratios*) closes it with **Update BOM** (uses the New ratio column, pre-filled with the suggestion: last 3 periods, Σ BOM use ÷ Σ actual use × current ratio; the owner can change it) or **Keep BOM as is**. The latest closed check of a wood type can be **undone** (removes its stock correction and ratio change). Closing posts the difference as a stock adjustment (reason *Yard stock check*) so the yard stock matches the estimate, and adds any new ratio from the next day. One open check per wood type at a time. The dashboard shows a **Log yard** card: estimated stock per wood type, the last check's ₹ difference and checks waiting for the owner. Sample data: a closed first count for rubber and a jungle check waiting for the owner. (The plan's optional accuracy add-ons and owner reports are not included.)
- **Stock units:** Wood, Unsize, Waste and Resin are kept in kg. Veneer is kept in square feet per veneer type (the type already holds its length and thickness). Plywood is kept in sheets per grade × size × thickness; sheet quantities must be whole numbers.
- **Veneer subcategories:** a veneer type is defined by the log used (a Wood subcategory), length in feet and thickness. Its name is built automatically, e.g. `Jungle-3feet-1.5mm`, and changes if those are edited.
- **Company modules:** each own company ticks what it does — Plywood, Veneer, Resin, Weighbridge (Plywood and Veneer ticked by default). Unticked parts are hidden from the menu, dashboard and pages for that company; nothing is deleted. Turning Resin on adds a **Chemicals** category (kg) with Formalin and Powder.
- **Veneer BOM:** one per veneer type: log used (filled in from the type), **sq ft of veneer per ton of logs**, by-products per ton (**waste kg** into a Waste item, defaulting to the same wood as the log, and **short core sq ft** into Core · Short Core), **labour per sq ft** and named **other expenses per sq ft**. Only one active veneer BOM per type.
- **Veneer production:** enter veneer types and sq ft made. Logs = sq ft ÷ sq ft per ton × 1000 kg; by-products = tons of logs × the per-ton figures. All are editable. Saving is refused if logs are short. Veneer is valued at log cost + labour/other; by-products come in at no cost.
- **Plywood BOM:** per product (grade × size × thickness): veneer types and sq ft per board, resin kg per board, waste %, **labour per board** and named **other expenses per board**.
- **Plywood production:** one entry holds **several products** (each = BOM × boards). Each product's materials come from its BOM with the waste allowance (editable); stock is checked across all products together. Each product comes into stock at its own materials + labour/other cost.
- **Resin BOM:** per batch: chemicals in (kg), resin kg out, labour and other expenses per batch. **Resin production:** one entry holds several recipes (BOM × batches, decimals allowed); chemicals go out, resin comes in at cost; the actual resin made is editable.
- **Dryer log:** date and time, dryer (optional), number of employees, steam reading and a required photo of it. Per company.
- **Weighing slip:** Party and Vehicle can be added from the slip form itself (inline, no pop-up). **Save as draft** checks everything except the photos and records nothing in accounts or stock; **Complete slip** (all four photos) posts it. Weighbridge charge defaults to *Add to party account*. **Tea** is our own cash expense (*Tea Expense*, cash out) and is no longer cut from the supplier's amount.
- **Production numbering:** `VNR` veneer, `PRD` plywood, `RSN` resin, per company and financial year (e.g. `PPL/PRD/26-27/0001`). BOMs are shared by all companies; production runs and stock belong to the selected company.
- **Stock adjustments:** these record opening stock, issues to production, sales, wastage and physical-count corrections. A stock-out cannot exceed the stock available. Stock Movement shows a running balance per item, and both stock screens can be printed or exported as CSV.
- **Labour:** Labour Master (department, opening balance as Advance or Wages due) with a statement page. Wages entries record wages earned, advance recovered and amount paid now. Advance entries give money ahead, and Pay pending wages settles wages left due. All of these post to the day book and the labour's statement.
- **GST Rates master:** every GST dropdown (purchase slips, weighbridge charge rate, income/expense, category defaults) lists the active rates from Masters → GST Rates. Each rate has a name, %, HSN/SAC codes and a description. Once a rate has been used, its % is locked and it can only be made inactive; saved entries keep their original rate.
- **HSN & GST per item:**
  - Each category has an HSN code and a default purchase GST %.
  - Each subcategory follows its category's HSN and GST ("Same as category" switches on) unless given its own; own values show an "own" badge.
  - Changing a category updates every subcategory that follows it, while subcategories with their own values keep them.
  - Purchase slips default to the subcategory's rate, store the HSN, and print it. The GST Summary has an HSN column.
- **Size and Thickness masters:** sheet sizes are stored as width × height in feet, with area worked out automatically. Defaults: 8×4, 7×4, 6×4, 8×3, 7×3 and 6×3 ft. Thicknesses are stored in mm. Defaults: 4, 6, 9, 12, 16, 18, 19 and 25 mm. Both are shared by all companies and ready for the future plywood items, sales and production screens.
- **Party categories:** suppliers have a Supplier Category (Veneer, Wood, Face) and customers a Customer Category (Plywood, Waste). The Payables & Receivables report can be filtered by either.
- **GST:**
  - The own company's GSTIN turns GST on.
  - Weighbridge charges are entered GST-inclusive, at 18% by default.
  - Purchase slips default to the category's GST % when the supplier has a GSTIN, and the party payable includes that GST.
  - Manual income and expense entries take a GST % on top of the amount.
  - The GST Summary splits tax into CGST + SGST, or IGST when the party is in another state (by GSTIN state code).
  - Profit & Loss uses amounts excluding GST.
- **Dashboard net balance:** cash + bank + receivables + labour advances + stock value − payables − wages due − net GST payable.
- **No duplicate weighbridge income:** *Income From Weighbridge* cannot be chosen for a manual income entry.
- **Bank account required:** a bank account is required for Bank Transfer, UPI and Cheque. A cheque also needs its cheque number.
- **Permissions:** permissions are checked on page load and again when each action runs, not only by hiding menus. The Owner can edit the Admin and Weighbridge User permissions in Role Management.

### Debit / Credit convention

- **Party statement:** Debit means the party owes us more or we paid them (payments, charges on account). Credit means we owe the party more or they paid us (purchase payables, receipts). The balance is shown as *Dr* (receivable) or *Cr* (payable), and opening balances are included.
- **Day book:** amounts are shown against the account named in the row. The opening and closing balances are cash plus all banks. Non-cash rows (purchase payables, charges on account) are tagged.

## Moving to Django + PostgreSQL later

- Every `PP.DB` collection corresponds to a model: `parties`, `companies`, `categories`, `subcategories`, `unions`, `vehicles`, `employees`, `roles`, `slips`, `ledger`, `banks`, `payments`, `receipts`, `incomeExpenses`, `heads`, `stock` (movements), `stockAdjustments`, `labours`, `labourEntries`, `departments`, `supplierCategories`, `customerCategories`, `sizes`, `thicknesses`.
- To connect a backend, replace the `PP.DB` methods and `PP.Ledger.post*` with API calls. Posting should happen server-side inside a transaction.
- **Weighbridge hardware:** replace `PP.Weighbridge.read()` in `storage.js`. It currently returns a simulated reading. Point it to a local agent or serial bridge that returns the indicator weight.
- **Photos:** `PP.Images` stores Blobs in IndexedDB. In production these become file uploads (for example S3 or the local filesystem through Django storage).

## Limitations

- LocalStorage is **not** a production database. The data belongs to one browser profile, has no multi-user sync and is not backed up.
- Passwords are stored in plain text in the browser for the demo. Real authentication must happen on the server with hashed passwords.
