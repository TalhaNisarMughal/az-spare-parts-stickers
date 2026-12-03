import { Paperclip, Printer } from 'lucide-react'
import { fmtDay, fmtMoney } from '../../api/client'

/** YYYY-MM-DD -> "16 Oct 2026", read as a local calendar day. */
const fmtLocalDay = (day) => fmtDay(`${day}T00:00:00`)

/**
 * Every lot of stock ever bought, as one running account — across all
 * suppliers or narrowed to one. Answers "what did I buy, from whom, when".
 */
export default function PurchaseLedger({ data, onPrint, onOpenItem, onOpenSupplier, onOpenReceipt, onPickDay }) {
  const { supplier: sup, summary: s, entries, purchases, by_supplier: bySupplier, by_day: byDay, top_items: topItems } = data
  const due = s.outstanding > 0
  const allSuppliers = !sup

  return (
    <>
      <div className="ledger-head">
        <div>
          <h2 className="ledger-title">{allSuppliers ? 'All suppliers' : sup.name}</h2>
          {sup && (
            <p className="ledger-sub">
              {sup.phone && <span className="mono">{sup.phone}</span>}
              {sup.phone && sup.address && ' · '}
              {sup.address}
            </p>
          )}
          <p className="ledger-sub">
            {allSuppliers && `${s.all_time_suppliers} supplier(s) · `}
            {s.all_time_purchases} purchase(s) all time · First {fmtDay(s.first_purchase)} · Last {fmtDay(s.last_purchase)}
          </p>
        </div>
        <button className="btn btn-primary" onClick={onPrint}>
          <Printer size={16} /> Preview / Print PDF
        </button>
      </div>

      <div className="stat-grid ledger-stats">
        <div className="stat-card">
          <div className="stat-label">Opening balance</div>
          <div className="stat-value">{fmtMoney(data.opening_balance)}</div>
          <div className="stat-sub">Owed before this period</div>
        </div>
        <div className="stat-card stat-card--blue">
          <div className="stat-label">Bought in period</div>
          <div className="stat-value">{fmtMoney(s.period_bought)}</div>
          <div className="stat-sub">
            {s.period_purchases} purchase(s) · {s.period_units} unit(s)
            {allSuppliers && ` · ${s.period_suppliers} supplier(s)`}
          </div>
        </div>
        <div className="stat-card stat-card--green">
          <div className="stat-label">Paid in period</div>
          <div className="stat-value">{fmtMoney(s.period_paid)}</div>
          <div className="stat-sub">{s.period_payments} payment(s) handed over</div>
        </div>
        <div className={`stat-card ${s.period_remaining > 0 ? 'stat-card--amber' : 'stat-card--green'}`}>
          <div className="stat-label">Still owed on these</div>
          <div className="stat-value">{fmtMoney(s.period_remaining)}</div>
          <div className="stat-sub">On the purchases shown</div>
        </div>
        <div className={`stat-card ${due ? 'stat-card--amber' : 'stat-card--green'}`}>
          <div className="stat-label">Total balance owed</div>
          <div className="stat-value">{fmtMoney(s.outstanding)}</div>
          <div className="stat-sub">{s.open_purchases} owed · {s.closed_purchases} paid · all time</div>
        </div>
      </div>

      <div className="card">
        <div className="card-title-row">
          <h2>Running account</h2>
          <span className="ledger-count">{entries.length} row(s)</span>
        </div>
        <p className="ledger-note">
          Purchases are debits (what you owe), payments are credits. The <b>Balance</b> column is the true amount owed to{' '}
          {allSuppliers ? 'all suppliers together' : 'this supplier'} at that moment across the whole history — filters only hide rows, they never distort it.
        </p>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Date</th>
                {allSuppliers && <th>Supplier</th>}
                <th>Particulars</th>
                <th>No.</th>
                <th className="th-num">Qty</th>
                <th className="th-num">Debit (owed)</th>
                <th className="th-num">Credit (paid)</th>
                <th className="th-num">Balance</th>
              </tr>
            </thead>
            <tbody>
              <tr className="ledger-opening">
                <td className="td-muted">—</td>
                <td className="td-strong" colSpan={allSuppliers ? 2 : 1}>Opening balance</td>
                <td colSpan={4} />
                <td className="td-num mono td-strong">{fmtMoney(data.opening_balance)}</td>
              </tr>
              {entries.length === 0 ? (
                <tr><td colSpan={allSuppliers ? 8 : 7} className="empty-cell">No purchases or payments for these filters.</td></tr>
              ) : (
                entries.map((e, i) => (
                  <tr key={i} className={`ledger-row ledger-row--${e.kind === 'purchase' ? 'bill' : 'payment'}`}>
                    <td className="td-muted">{fmtDay(e.date)}</td>
                    {allSuppliers && (
                      <td>
                        <button className="link-btn td-strong" onClick={() => onOpenSupplier(e.supplier_id)}>{e.supplier_name}</button>
                      </td>
                    )}
                    <td>
                      <span className={`entry-tag entry-tag--${e.kind === 'purchase' ? 'bill' : 'payment'}`}>
                        {e.kind === 'purchase' ? 'PURCHASE' : 'PAYMENT'}
                      </span>{' '}
                      {e.kind === 'purchase' ? (
                        <button className="link-btn" onClick={() => onOpenItem(e.stock_barcode)}>{e.particulars}</button>
                      ) : (
                        e.particulars
                      )}
                    </td>
                    <td className="mono td-muted">#{e.purchase_id}</td>
                    <td className="td-num mono">{e.units || '—'}</td>
                    <td className="td-num mono">{e.debit ? fmtMoney(e.debit) : '—'}</td>
                    <td className="td-num mono amount-clear">{e.credit ? fmtMoney(e.credit) : '—'}</td>
                    <td className="td-num mono td-strong">{fmtMoney(e.balance)}</td>
                  </tr>
                ))
              )}
              <tr className="ledger-total">
                <td colSpan={allSuppliers ? 4 : 3}>Total for period</td>
                <td className="td-num mono">{s.period_units}</td>
                <td className="td-num mono">{fmtMoney(s.period_bought)}</td>
                <td className="td-num mono">{fmtMoney(s.period_paid)}</td>
                <td className={`td-num mono ${due ? 'amount-due' : 'amount-clear'}`}>{fmtMoney(s.outstanding)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <div className="ledger-split">
        {byDay.length > 0 && (
          <div className="card">
            <div className="card-title-row">
              <h2>Day by day</h2>
              <span className="ledger-count">{byDay.length} day(s)</span>
            </div>
            <p className="ledger-note">Click a date to see only that day.</p>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Date</th>
                    <th className="th-num">Purchases</th>
                    {allSuppliers && <th className="th-num">Suppliers</th>}
                    <th className="th-num">Units</th>
                    <th className="th-num">Bought</th>
                    <th className="th-num">Paid</th>
                  </tr>
                </thead>
                <tbody>
                  {byDay.map((d) => (
                    <tr key={d.day}>
                      <td>
                        <button className="link-btn td-strong" onClick={() => onPickDay(d.day)}>{fmtLocalDay(d.day)}</button>
                      </td>
                      <td className="td-num mono">{d.purchases}</td>
                      {allSuppliers && <td className="td-num mono">{d.suppliers}</td>}
                      <td className="td-num mono">{d.units}</td>
                      <td className="td-num mono td-strong">{fmtMoney(d.bought)}</td>
                      <td className="td-num mono amount-clear">{d.paid ? fmtMoney(d.paid) : '—'}</td>
                    </tr>
                  ))}
                  <tr className="ledger-total">
                    <td>Total</td>
                    <td className="td-num mono">{byDay.reduce((a, d) => a + d.purchases, 0)}</td>
                    {allSuppliers && <td />}
                    <td className="td-num mono">{byDay.reduce((a, d) => a + d.units, 0)}</td>
                    <td className="td-num mono">{fmtMoney(byDay.reduce((a, d) => a + d.bought, 0))}</td>
                    <td className="td-num mono">{fmtMoney(byDay.reduce((a, d) => a + d.paid, 0))}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        )}

        {allSuppliers && bySupplier.length > 0 && (
          <div className="card">
            <div className="card-title-row">
              <h2>By supplier</h2>
              <span className="ledger-count">{bySupplier.length} supplier(s) in this period</span>
            </div>
            <p className="ledger-note">Click a name to see only that supplier.</p>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Supplier</th>
                    <th className="th-num">Purchases</th>
                    <th className="th-num">Units</th>
                    <th className="th-num">Bought</th>
                    <th className="th-num">Paid in period</th>
                    <th className="th-num">Still owed</th>
                  </tr>
                </thead>
                <tbody>
                  {bySupplier.map((t) => (
                    <tr key={t.supplier_id}>
                      <td><button className="link-btn td-strong" onClick={() => onOpenSupplier(t.supplier_id)}>{t.supplier_name}</button></td>
                      <td className="td-num mono">{t.purchases}</td>
                      <td className="td-num mono">{t.units}</td>
                      <td className="td-num mono td-strong">{fmtMoney(t.bought)}</td>
                      <td className="td-num mono amount-clear">{t.paid_in_period ? fmtMoney(t.paid_in_period) : '—'}</td>
                      <td className={`td-num mono ${t.remaining_on_these > 0 ? 'amount-due' : 'amount-clear'}`}>{fmtMoney(t.remaining_on_these)}</td>
                    </tr>
                  ))}
                  <tr className="ledger-total">
                    <td>Total</td>
                    <td className="td-num mono">{bySupplier.reduce((a, t) => a + t.purchases, 0)}</td>
                    <td className="td-num mono">{bySupplier.reduce((a, t) => a + t.units, 0)}</td>
                    <td className="td-num mono">{fmtMoney(bySupplier.reduce((a, t) => a + t.bought, 0))}</td>
                    <td className="td-num mono">{fmtMoney(bySupplier.reduce((a, t) => a + t.paid_in_period, 0))}</td>
                    <td className="td-num mono">{fmtMoney(bySupplier.reduce((a, t) => a + t.remaining_on_these, 0))}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      <div className="card">
        <div className="card-title-row">
          <h2>Purchase detail</h2>
          <span className="ledger-count">{purchases.length} purchase(s)</span>
        </div>
        {purchases.length === 0 ? (
          <p className="empty-note">No purchases for these filters.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>No.</th>
                  {allSuppliers && <th>Supplier</th>}
                  <th>Item</th>
                  <th className="th-num">Qty</th>
                  <th className="th-num">Cost / Unit</th>
                  <th className="th-num">Total</th>
                  <th className="th-num">Paid</th>
                  <th className="th-num">Remaining</th>
                  <th>Status</th>
                  <th>Note</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {purchases.map((p) => (
                  <tr key={p.id} className={`ledger-row ledger-row--${p.status}`}>
                    <td className="td-muted">{fmtDay(p.purchase_date)}</td>
                    <td className="mono td-muted">#{p.id}</td>
                    {allSuppliers && (
                      <td><button className="link-btn td-strong" onClick={() => onOpenSupplier(p.supplier_id)}>{p.supplier_name}</button></td>
                    )}
                    <td>
                      <button className="link-btn" onClick={() => onOpenItem(p.stock_barcode)}>{p.item_name}</button>
                      <div className="td-muted mono">{p.stock_barcode}</div>
                    </td>
                    <td className="td-num mono">{p.qty}</td>
                    <td className="td-num mono">{fmtMoney(p.cost_price)}</td>
                    <td className="td-num mono td-strong">{fmtMoney(p.total_cost)}</td>
                    <td className="td-num mono">{fmtMoney(p.paid_amount)}</td>
                    <td className={`td-num mono ${p.remaining_balance > 0 ? 'amount-due' : 'amount-clear'}`}>{fmtMoney(p.remaining_balance)}</td>
                    <td><span className={`status-chip status-chip--${p.status}`}>{p.status === 'open' ? 'Owed' : 'Paid'}</span></td>
                    <td className="td-muted">{p.note || '—'}</td>
                    <td className="td-actions">
                      {p.receipt_id && (
                        <button className="icon-btn icon-btn--has" title="View receipt" onClick={() => onOpenReceipt(p)}>
                          <Paperclip size={15} />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {topItems.length > 0 && (
        <div className="card">
          <div className="card-title-row">
            <h2>Items bought</h2>
            <span className="ledger-count">{topItems.length} item(s) in this period</span>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Item</th>
                  <th>Barcode</th>
                  <th className="th-num">Total Qty</th>
                  <th className="th-num">Lots</th>
                  {allSuppliers && <th className="th-num">Suppliers</th>}
                  <th className="th-num">Avg Cost / Unit</th>
                  <th className="th-num">Amount</th>
                </tr>
              </thead>
              <tbody>
                {topItems.map((t) => (
                  <tr key={t.stock_barcode}>
                    <td><button className="link-btn td-strong" onClick={() => onOpenItem(t.stock_barcode)}>{t.item_name}</button></td>
                    <td className="mono td-muted">{t.stock_barcode}</td>
                    <td className="td-num mono">{t.qty}</td>
                    <td className="td-num mono">{t.lots}</td>
                    {allSuppliers && <td className="td-num mono">{t.suppliers}</td>}
                    <td className="td-num mono">{fmtMoney(t.avg_cost)}</td>
                    <td className="td-num mono td-strong">{fmtMoney(t.amount)}</td>
                  </tr>
                ))}
                <tr className="ledger-total">
                  <td colSpan={2}>Total</td>
                  <td className="td-num mono">{topItems.reduce((a, t) => a + t.qty, 0)}</td>
                  <td className="td-num mono">{topItems.reduce((a, t) => a + t.lots, 0)}</td>
                  {allSuppliers && <td />}
                  <td />
                  <td className="td-num mono">{fmtMoney(topItems.reduce((a, t) => a + t.amount, 0))}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}
    </>
  )
}
