import { Package, Search, ShoppingCart, Truck, UserCog, Users } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import api, { apiError, fmtDay, fmtMoney } from '../api/client'
import PdfModal from '../components/bills/PdfModal'
import CustomerLedger from '../components/ledgers/CustomerLedger'
import ItemLedger from '../components/ledgers/ItemLedger'
import LedgerFilters from '../components/ledgers/LedgerFilters'
import LedgerPdfModal from '../components/ledgers/LedgerPdfModal'
import PurchaseLedger from '../components/ledgers/PurchaseLedger'
import SalesmanLedger from '../components/ledgers/SalesmanLedger'
import SupplierLedger from '../components/ledgers/SupplierLedger'
import ReceiptModal from '../components/ReceiptModal'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'

const ALL_TABS = [
  { key: 'customer', label: 'Customer Ledger', icon: Users },
  { key: 'salesman', label: 'Salesman Ledger', icon: UserCog },
  { key: 'item', label: 'Item Ledger', icon: Package },
  { key: 'supplier', label: 'Supplier Ledger', icon: Truck, admin: true },
  { key: 'purchases', label: 'Purchase Ledger', icon: ShoppingCart, admin: true },
]

// The purchase ledger needs no subject: "all suppliers" is its default scope.
const ALL = 'all'

const EMPTY_FILTERS = { q: '', dateFrom: '', dateTo: '', status: '', customerCode: '', salesman: '' }

export default function Ledgers() {
  const toast = useToast()
  const { user } = useAuth()
  const TABS = ALL_TABS.filter((t) => !t.admin || user?.role === 'admin')
  const [params, setParams] = useSearchParams()

  const tab = TABS.some((t) => t.key === params.get('tab')) ? params.get('tab') : 'customer'
  const selected = params.get('id') || (tab === 'purchases' ? ALL : '')

  const [directory, setDirectory] = useState({ customers: [], salesmen: [], items: [], suppliers: [] })
  const [receipt, setReceipt] = useState(null)
  const [pickerQuery, setPickerQuery] = useState('')
  const [filters, setFilters] = useState(EMPTY_FILTERS)
  // Held as { key, payload }: `tab` flips synchronously with the URL, so a
  // payload fetched for the previous subject would otherwise be handed to a
  // view expecting a different shape for one render, crashing it.
  const [entry, setEntry] = useState(null)
  const [loading, setLoading] = useState(false)
  const [showPdf, setShowPdf] = useState(false)
  const [billPdf, setBillPdf] = useState(null)

  // ------------------------------------------------------------- directory
  useEffect(() => {
    api
      .get('/ledgers/directory')
      .then(({ data }) => setDirectory(data))
      .catch((err) => toast.error(apiError(err)))
  }, []) // eslint-disable-line

  // --------------------------------------------------------------- routing
  const go = useCallback(
    (nextTab, id) => {
      setParams(id ? { tab: nextTab, id } : { tab: nextTab }, { replace: false })
    },
    [setParams]
  )

  const openCustomer = (code) => go('customer', code)
  const openSalesman = (name) => go('salesman', name)
  const openItem = (barcode) => go('item', barcode)
  const openSupplier = (id) => go('supplier', String(id))

  // Filters that only make sense for one ledger are cleared when the subject
  // changes, so a stale "only customer X" never silently narrows a new report.
  useEffect(() => {
    setFilters((f) => ({ ...f, customerCode: '', salesman: '' }))
    setPickerQuery('')
  }, [tab, selected])

  // ------------------------------------------------------------ ledger load
  const queryParams = useMemo(
    () => ({
      date_from: filters.dateFrom || undefined,
      date_to: filters.dateTo || undefined,
      status: filters.status || undefined,
      q: filters.q || undefined,
      customer_code: filters.customerCode || undefined,
      salesman: tab === 'item' ? filters.salesman || undefined : undefined,
      tz_offset: new Date().getTimezoneOffset(),
      ...(tab === 'customer' ? { code: selected } : {}),
      ...(tab === 'salesman' ? { name: selected } : {}),
      ...(tab === 'item' ? { barcode: selected } : {}),
      ...(tab === 'supplier' ? { id: selected } : {}),
      ...(tab === 'purchases' && selected !== ALL ? { supplier_id: selected } : {}),
    }),
    [tab, selected, filters]
  )

  const subjectKey = `${tab}|${selected}`

  useEffect(() => {
    if (!selected) {
      setEntry(null)
      return
    }
    let cancelled = false
    setLoading(true)
    const t = setTimeout(() => {
      api
        .get(`/ledgers/${tab}`, { params: queryParams })
        .then(({ data }) => !cancelled && setEntry({ key: subjectKey, payload: data }))
        .catch((err) => {
          if (cancelled) return
          setEntry(null)
          toast.error(apiError(err))
        })
        .finally(() => !cancelled && setLoading(false))
    }, 250)
    return () => {
      cancelled = true
      clearTimeout(t)
    }
  }, [tab, selected, queryParams]) // eslint-disable-line

  // Only ever hand a view the payload that was fetched for what it is showing.
  const data = entry && entry.key === subjectKey ? entry.payload : null

  // ---------------------------------------------------------------- picker
  const pickerRows = useMemo(() => {
    const needle = pickerQuery.trim().toLowerCase()
    const match = (...fields) =>
      !needle || fields.some((f) => String(f ?? '').toLowerCase().includes(needle))

    if (tab === 'customer')
      return directory.customers
        .filter((c) => match(c.customer_name, c.customer_code, c.phone_number, c.shop_name))
        .map((c) => ({
          id: c.customer_code,
          title: c.customer_name,
          sub: `${c.customer_code}${c.shop_name ? ` · ${c.shop_name}` : ''}`,
          meta: `${c.bills} bill(s) · ${fmtDay(c.last_purchase)}`,
          value: fmtMoney(c.outstanding),
          danger: c.outstanding > 0,
        }))

    if (tab === 'salesman')
      return directory.salesmen
        .filter((s) => match(s.salesman_name))
        .map((s) => ({
          id: s.salesman_name,
          title: s.salesman_name,
          sub: `${s.bills} bill(s) · ${s.customers} customer(s)`,
          meta: `Last sale ${fmtDay(s.last_sale)}`,
          value: fmtMoney(s.total_billed),
        }))

    if (tab === 'supplier')
      return (directory.suppliers || [])
        .filter((s) => match(s.name, s.phone))
        .map((s) => ({
          id: String(s.id),
          title: s.name,
          sub: s.phone || '—',
          meta: `${s.purchases} purchase(s) · ${fmtDay(s.last_purchase)}`,
          value: fmtMoney(s.outstanding),
          danger: s.outstanding > 0,
        }))

    if (tab === 'purchases') {
      const sups = directory.suppliers || []
      const all = {
        id: ALL,
        title: 'All suppliers',
        sub: `${sups.length} supplier(s)`,
        meta: `${sups.reduce((a, s) => a + s.purchases, 0)} purchase(s) all time`,
        value: fmtMoney(sups.reduce((a, s) => a + (s.outstanding || 0), 0)),
        danger: sups.some((s) => s.outstanding > 0),
      }
      const rows = sups
        .filter((s) => match(s.name, s.phone))
        .map((s) => ({
          id: String(s.id),
          title: s.name,
          sub: s.phone || '—',
          meta: `${s.purchases} purchase(s) · ${fmtDay(s.last_purchase)}`,
          value: fmtMoney(s.total_bought),
          danger: false,
        }))
      return needle ? rows : [all, ...rows]
    }

    return directory.items
      .filter((i) => match(i.stock_name, i.stock_barcode))
      .map((i) => ({
        id: i.stock_barcode,
        title: i.stock_name,
        sub: `${i.stock_barcode} · ${i.qty_in_stock} in stock`,
        meta: `${i.units_sold} sold · ${i.bills} bill(s)`,
        value: fmtMoney(i.revenue),
      }))
  }, [tab, directory, pickerQuery])

  const pdfConfig = {
    customer: {
      url: '/ledgers/customer/pdf',
      title: `Customer ledger — ${data?.customer?.customer_name || ''}`,
      filename: `customer-ledger-${selected}.pdf`,
    },
    salesman: {
      url: '/ledgers/salesman/pdf',
      title: `Salesman ledger — ${data?.salesman_name || ''}`,
      filename: `salesman-ledger-${selected}.pdf`,
    },
    item: {
      url: '/ledgers/item/pdf',
      title: `Item ledger — ${data?.item?.stock_name || ''}`,
      filename: `item-ledger-${selected}.pdf`,
    },
    supplier: {
      url: '/ledgers/supplier/pdf',
      title: `Supplier ledger — ${data?.supplier?.name || ''}`,
      filename: `supplier-ledger-${selected}.pdf`,
    },
    purchases: {
      url: '/ledgers/purchases/pdf',
      title: `Purchase ledger — ${data?.scope || ''}`,
      filename: `purchase-ledger-${selected === ALL ? 'all-suppliers' : selected}.pdf`,
    },
  }[tab]

  const customerOptions = directory.customers
  const salesmanOptions = directory.salesmen

  // One calendar day = From and To set to the same date.
  const dayValue = filters.dateFrom && filters.dateFrom === filters.dateTo ? filters.dateFrom : ''
  const pickDay = (day) => setFilters((f) => ({ ...f, dateFrom: day, dateTo: day }))

  const extraFilters = (
    <>
      {tab === 'purchases' && (
        <label className="filter-field">
          <span>Single day</span>
          <input type="date" value={dayValue} onChange={(e) => pickDay(e.target.value)} />
        </label>
      )}
      {tab === 'salesman' && (
        <label className="filter-field">
          <span>Customer</span>
          <select
            value={filters.customerCode}
            onChange={(e) => setFilters((f) => ({ ...f, customerCode: e.target.value }))}
          >
            <option value="">All customers</option>
            {customerOptions.map((c) => (
              <option key={c.customer_code} value={c.customer_code}>
                {c.customer_name}
              </option>
            ))}
          </select>
        </label>
      )}
      {tab === 'item' && (
        <>
          <label className="filter-field">
            <span>Customer</span>
            <select
              value={filters.customerCode}
              onChange={(e) => setFilters((f) => ({ ...f, customerCode: e.target.value }))}
            >
              <option value="">All customers</option>
              {customerOptions.map((c) => (
                <option key={c.customer_code} value={c.customer_code}>
                  {c.customer_name}
                </option>
              ))}
            </select>
          </label>
          <label className="filter-field">
            <span>Salesman</span>
            <select
              value={filters.salesman}
              onChange={(e) => setFilters((f) => ({ ...f, salesman: e.target.value }))}
            >
              <option value="">All salesmen</option>
              {salesmanOptions.map((s) => (
                <option key={s.salesman_name} value={s.salesman_name}>
                  {s.salesman_name}
                </option>
              ))}
            </select>
          </label>
        </>
      )}
    </>
  )

  const subjectNoun = { customer: 'customer', salesman: 'salesman', item: 'item', supplier: 'supplier', purchases: 'supplier' }[tab]

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>Ledgers</h1>
          <p className="page-sub">
            Complete track records — every purchase, payment and running balance, filterable and
            printable.
          </p>
        </div>
      </header>

      <div className="segmented ledger-tabs">
        {TABS.map((t) => {
          const Icon = t.icon
          return (
            <button
              key={t.key}
              className={tab === t.key ? 'active' : ''}
              onClick={() => go(t.key, t.key === 'purchases' ? ALL : '')}
            >
              <Icon size={15} /> {t.label}
            </button>
          )
        })}
      </div>

      <div className="ledger-layout">
        {/* ------------------------- picker ------------------------- */}
        <aside className="ledger-picker card">
          <div className="search-box search-box--block">
            <Search size={15} />
            <input
              placeholder={`Search ${subjectNoun}s…`}
              value={pickerQuery}
              onChange={(e) => setPickerQuery(e.target.value)}
            />
          </div>
          <div className="picker-list">
            {pickerRows.length === 0 ? (
              <p className="empty-note">No {subjectNoun}s found.</p>
            ) : (
              pickerRows.map((r) => (
                <button
                  key={r.id}
                  className={`picker-item ${selected === r.id ? 'is-selected' : ''}`}
                  onClick={() => go(tab, r.id)}
                >
                  <div className="picker-main">
                    <div className="picker-title">{r.title}</div>
                    <div className="picker-sub mono">{r.sub}</div>
                    <div className="picker-meta">{r.meta}</div>
                  </div>
                  <div className={`picker-value mono ${r.danger ? 'amount-due' : ''}`}>{r.value}</div>
                </button>
              ))
            )}
          </div>
        </aside>

        {/* ------------------------- ledger ------------------------- */}
        <section className="ledger-body">
          {!selected ? (
            <div className="card ledger-placeholder">
              <h2>Pick a {subjectNoun} to open its ledger</h2>
              <p className="page-sub">
                {tab === 'customer' &&
                  'Every bill and every deposit in date order, with the running balance after each entry.'}
                {tab === 'salesman' &&
                  'What this salesman sold, to which customers, on what date, and the total sales generated.'}
                {tab === 'item' &&
                  'Where this item went — which customers bought it, in what quantity, and what it earned.'}
                {tab === 'supplier' &&
                  'Everything you bought from this supplier, every payment you made, and what you still owe.'}
                {tab === 'purchases' &&
                  'Every lot of stock you bought — pick a day, a month or a supplier to see exactly what was bought and when.'}
              </p>
            </div>
          ) : (
            <>
              <div className="card ledger-filters-card">
                <LedgerFilters
                  value={{
                    ...filters,
                    extraActive: !!(filters.customerCode || filters.salesman),
                  }}
                  onChange={(v) => setFilters({ ...EMPTY_FILTERS, ...v })}
                  extra={extraFilters}
                  searchPlaceholder={
                    tab === 'customer'
                      ? 'Search items, barcode, bill ID or salesman…'
                      : tab === 'salesman'
                        ? 'Search customer, item, barcode or bill ID…'
                        : tab === 'supplier'
                          ? 'Search item, barcode or note…'
                          : tab === 'purchases'
                            ? 'Search supplier, item, barcode or note…'
                            : 'Search customer, code, phone or salesman…'
                  }
                />
              </div>

              {loading && !data ? (
                <div className="card">
                  <p className="empty-note">Building ledger…</p>
                </div>
              ) : !data ? (
                <div className="card">
                  <p className="empty-note">This ledger could not be loaded.</p>
                </div>
              ) : (
                <div className={loading ? 'is-refreshing' : ''}>
                  {tab === 'customer' && (
                    <CustomerLedger
                      data={data}
                      onPrint={() => setShowPdf(true)}
                      onOpenBill={setBillPdf}
                      onOpenSalesman={openSalesman}
                      onOpenItem={openItem}
                    />
                  )}
                  {tab === 'salesman' && (
                    <SalesmanLedger
                      data={data}
                      onPrint={() => setShowPdf(true)}
                      onOpenBill={setBillPdf}
                      onOpenCustomer={openCustomer}
                      onOpenItem={openItem}
                    />
                  )}
                  {tab === 'item' && (
                    <ItemLedger
                      data={data}
                      onPrint={() => setShowPdf(true)}
                      onOpenBill={setBillPdf}
                      onOpenCustomer={openCustomer}
                      onOpenSalesman={openSalesman}
                    />
                  )}
                  {tab === 'supplier' && (
                    <SupplierLedger
                      data={data}
                      onPrint={() => setShowPdf(true)}
                      onOpenItem={openItem}
                      onOpenReceipt={(p) => setReceipt(p)}
                    />
                  )}
                  {tab === 'purchases' && (
                    <PurchaseLedger
                      data={data}
                      onPrint={() => setShowPdf(true)}
                      onOpenItem={openItem}
                      onOpenSupplier={(id) => go('purchases', String(id))}
                      onOpenReceipt={(p) => setReceipt(p)}
                      onPickDay={pickDay}
                    />
                  )}
                </div>
              )}
            </>
          )}
        </section>
      </div>

      {showPdf && data && (
        <LedgerPdfModal
          title={pdfConfig.title}
          url={pdfConfig.url}
          params={queryParams}
          filename={pdfConfig.filename}
          onClose={() => setShowPdf(false)}
        />
      )}
      {billPdf && <PdfModal billId={billPdf} onClose={() => setBillPdf(null)} />}
      {receipt && (
        <ReceiptModal
          title={`Purchase receipt — ${receipt.item_name}`}
          subtitle={`${fmtDay(receipt.purchase_date)} · ${fmtMoney(receipt.total_cost)}`}
          receipt={{ id: receipt.receipt_id, filename: 'receipt', content_type: 'image/jpeg', size_bytes: 0, uploaded_at: null }}
          endpoint={`/purchases/${receipt.id}/receipt`}
          canEdit={false}
          onChanged={() => {}}
          onClose={() => setReceipt(null)}
        />
      )}
    </div>
  )
}
