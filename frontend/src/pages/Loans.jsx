import { AlarmClock, BookOpen, Handshake, Pencil, Plus, Search, Trash2, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import api, { apiError, fmtDay, fmtMoney, tzOffset } from '../api/client'
import { PRESETS } from '../components/ledgers/LedgerFilters'
import LoanDetailModal, { dueLabel, fmtDue } from '../components/loans/LoanDetailModal'
import LoanForm, { DIRECTIONS } from '../components/loans/LoanForm'
import Modal from '../components/Modal'
import { useToast } from '../context/ToastContext'
import { notifyLoansChanged } from '../hooks/useLoanReminders'

const EMPTY = {
  loans: [],
  filtered: { count: 0, amount: 0, repaid: 0, remaining: 0, they_owe_you: 0, you_owe_them: 0 },
  summary: null,
  people: [],
  remind_days: 7,
}

/**
 * Personal cash loans — money lent to people and money borrowed from them —
 * kept apart from the business books. Admin only.
 */
export default function Loans() {
  const toast = useToast()
  const [data, setData] = useState(EMPTY)
  const [loading, setLoading] = useState(true)
  const [q, setQ] = useState('')
  const [direction, setDirection] = useState('')
  const [status, setStatus] = useState('open')
  const [person, setPerson] = useState('')
  const [reminder, setReminder] = useState('')
  const [[dateFrom, dateTo], setRange] = useState(['', ''])
  const [modal, setModal] = useState(null) // null | { kind: 'new', direction } | { kind: 'edit', loan } | { kind: 'detail', loan }

  const load = async () => {
    setLoading(true)
    try {
      const { data } = await api.get('/loans', {
        params: {
          q: q || undefined,
          direction: direction || undefined,
          status: status || undefined,
          person: person || undefined,
          reminder: reminder || undefined,
          date_from: dateFrom || undefined,
          date_to: dateTo || undefined,
          tz_offset: tzOffset(),
        },
      })
      setData(data)
    } catch (err) {
      toast.error(apiError(err))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    const t = setTimeout(load, 250)
    return () => clearTimeout(t)
  }, [q, direction, status, person, reminder, dateFrom, dateTo]) // eslint-disable-line

  const changed = () => {
    load()
    notifyLoansChanged()
  }

  const remove = async (loan) => {
    const who = loan.direction === 'given' ? `lent to ${loan.person_name}` : `borrowed from ${loan.person_name}`
    if (!window.confirm(`Delete the ${fmtMoney(loan.amount)} loan ${who}? Its repayment history goes with it.`)) return
    try {
      await api.delete(`/loans/${loan.id}`)
      toast.success('Loan deleted.')
      setModal(null)
      changed()
    } catch (err) {
      toast.error(apiError(err))
    }
  }

  const s = data.summary
  const f = data.filtered
  const filtersActive = q || direction || status !== 'open' || person || reminder || dateFrom || dateTo
  const alerts = useMemo(() => data.loans.filter((l) => l.reminder), [data.loans])

  // `alerts` are the reminders among the rows shown; the header counts always
  // come from the all-loans summary so they never depend on the filters.
  const overdueCount = s?.overdue || 0
  const soonCount = s?.due_soon || 0

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>Loans</h1>
          <p className="page-sub">
            Personal cash you lent or borrowed — who, how much, when, and when it is due back. Kept apart from the business figures.
          </p>
        </div>
        <div className="recv-head-actions">
          <button className="btn btn-secondary" onClick={() => setModal({ kind: 'new', direction: 'taken' })}>
            <Plus size={16} /> I borrowed
          </button>
          <button className="btn btn-primary" onClick={() => setModal({ kind: 'new', direction: 'given' })}>
            <Plus size={16} /> I lent
          </button>
        </div>
      </header>

      {s && (
        <div className="stat-grid">
          <div className="stat-card stat-card--green">
            <span className="stat-label">People owe you</span>
            <strong className="stat-value">{fmtMoney(s.they_owe_you)}</strong>
            <span className="stat-sub">Outstanding on {fmtMoney(s.given_total)} lent · {fmtMoney(s.given_repaid)} returned</span>
          </div>
          <div className="stat-card stat-card--amber">
            <span className="stat-label">You owe people</span>
            <strong className="stat-value">{fmtMoney(s.you_owe_them)}</strong>
            <span className="stat-sub">Outstanding on {fmtMoney(s.taken_total)} borrowed · {fmtMoney(s.taken_repaid)} returned</span>
          </div>
          <div className={`stat-card ${s.net_position >= 0 ? 'stat-card--blue' : 'stat-card--red'}`}>
            <span className="stat-label">Net position</span>
            <strong className="stat-value">{fmtMoney(Math.abs(s.net_position))}</strong>
            <span className="stat-sub">{s.net_position >= 0 ? 'More is owed to you than you owe' : 'You owe more than is owed to you'}</span>
          </div>
          <div className={`stat-card ${overdueCount > 0 ? 'stat-card--red' : soonCount > 0 ? 'stat-card--amber' : ''}`}>
            <span className="stat-label">Reminders</span>
            <strong className="stat-value">{overdueCount + soonCount}</strong>
            <span className="stat-sub">
              {overdueCount} overdue · {soonCount} due within {data.remind_days} days · {s.no_due_date} with no date
            </span>
          </div>
        </div>
      )}

      {(overdueCount > 0 || soonCount > 0) && (
        <div className={`card reminder-card ${overdueCount > 0 ? 'reminder-card--overdue' : 'reminder-card--soon'}`}>
          <div className="card-title-row">
            <h2><AlarmClock size={18} /> Reminders</h2>
            {reminder !== 'any' && (
              <button className="btn btn-ghost btn-sm" onClick={() => { setReminder('any'); setStatus('open'); setPerson(''); setDirection(''); setQ(''); setRange(['', '']) }}>
                Show only these
              </button>
            )}
          </div>
          {alerts.length === 0 ? (
            <p className="field-note">The current filters hide them — press “Show only these” to list them.</p>
          ) : (
            <ul className="reminder-list">
              {alerts.slice(0, 8).map((l) => (
                <li key={l.id} className={`reminder-item reminder-item--${l.reminder}`}>
                  <button className="link-btn td-strong" onClick={() => setModal({ kind: 'detail', loan: l })}>
                    {l.person_name}
                  </button>
                  <span className={`loan-chip loan-chip--${l.direction}`}>{l.direction === 'given' ? 'owes you' : 'you owe'}</span>
                  <span className="mono td-strong">{fmtMoney(l.remaining_balance)}</span>
                  <span className={`reminder-when reminder-when--${l.reminder}`}>{dueLabel(l)}</span>
                  <span className="td-muted">· return by {fmtDue(l.due_date)}</span>
                </li>
              ))}
              {alerts.length > 8 && <li className="reminder-item td-muted">and {alerts.length - 8} more…</li>}
            </ul>
          )}
        </div>
      )}

      <div className="card">
        <div className="card-toolbar card-toolbar--filters">
          <div className="search-box">
            <Search size={15} />
            <input placeholder="Search name, phone or note…" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <label className="filter-field">
            <span>Person</span>
            <select value={person} onChange={(e) => setPerson(e.target.value)}>
              <option value="">Everyone</option>
              {data.people.map((p) => (
                <option key={p.person_name} value={p.person_name}>
                  {p.person_name}{p.open_loans ? ` (${p.open_loans} open)` : ''}
                </option>
              ))}
            </select>
          </label>
          <label className="filter-field">
            <span>Type</span>
            <select value={direction} onChange={(e) => setDirection(e.target.value)}>
              <option value="">Both</option>
              {DIRECTIONS.map((d) => (
                <option key={d.key} value={d.key}>{d.label}</option>
              ))}
            </select>
          </label>
          <label className="filter-field">
            <span>Status</span>
            <select value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="open">Open</option>
              <option value="closed">Settled</option>
              <option value="">All</option>
            </select>
          </label>
          <label className="filter-field">
            <span>Reminder</span>
            <select value={reminder} onChange={(e) => setReminder(e.target.value)}>
              <option value="">Any</option>
              <option value="overdue">Overdue</option>
              <option value="due_soon">Due soon</option>
              <option value="any">Overdue or due soon</option>
            </select>
          </label>
          <label className="filter-field">
            <span>Quick range</span>
            <select value="" onChange={(e) => setRange(e.target.value ? PRESETS[e.target.value]() : ['', ''])}>
              <option value="">Loan date…</option>
              <option value="last_7">Last 7 days</option>
              <option value="this_month">This month</option>
              <option value="last_month">Last month</option>
              <option value="last_30">Last 30 days</option>
              <option value="this_year">This year</option>
              <option value="last_year">Last year</option>
            </select>
          </label>
          <label className="filter-field">
            <span>From</span>
            <input type="date" value={dateFrom} onChange={(e) => setRange([e.target.value, dateTo])} />
          </label>
          <label className="filter-field">
            <span>To</span>
            <input type="date" value={dateTo} onChange={(e) => setRange([dateFrom, e.target.value])} />
          </label>
          {filtersActive && (
            <button className="btn btn-ghost btn-sm" onClick={() => { setQ(''); setDirection(''); setStatus('open'); setPerson(''); setReminder(''); setRange(['', '']) }}>
              <X size={14} /> Clear
            </button>
          )}
        </div>

        <div className="legend-row">
          <span className="legend legend--open">Still outstanding</span>
          <span className="legend legend--closed">Fully returned</span>
          <span className="legend legend--overdue">Past the return date</span>
        </div>

        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Date</th>
                <th>Person</th>
                <th>Type</th>
                <th className="th-num">Amount</th>
                <th className="th-num">Returned</th>
                <th className="th-num">Remaining</th>
                <th>Return by</th>
                <th>Status</th>
                <th>Note</th>
                <th className="th-actions">Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading && data.loans.length === 0 ? (
                <tr><td colSpan={10} className="empty-cell">Loading loans…</td></tr>
              ) : data.loans.length === 0 ? (
                <tr>
                  <td colSpan={10} className="empty-cell">
                    {filtersActive ? 'No loans match these filters.' : 'No open loans. Use “I lent” or “I borrowed” to record one.'}
                  </td>
                </tr>
              ) : (
                <>
                  {data.loans.map((l) => (
                    <tr key={l.id} className={`ledger-row ledger-row--${l.reminder === 'overdue' ? 'overdue' : l.status}`}>
                      <td className="td-muted">{fmtDay(l.loan_date)}</td>
                      <td>
                        <button className="link-btn td-strong" onClick={() => setModal({ kind: 'detail', loan: l })}>{l.person_name}</button>
                        {l.person_phone && <div className="td-muted mono">{l.person_phone}</div>}
                      </td>
                      <td><span className={`loan-chip loan-chip--${l.direction}`}>{l.direction === 'given' ? 'Lent · owes you' : 'Borrowed · you owe'}</span></td>
                      <td className="td-num mono td-strong">{fmtMoney(l.amount)}</td>
                      <td className="td-num mono">{l.repaid_amount ? fmtMoney(l.repaid_amount) : '—'}</td>
                      <td className={`td-num mono ${l.remaining_balance > 0 ? 'amount-due' : 'amount-clear'}`}>{fmtMoney(l.remaining_balance)}</td>
                      <td>
                        {l.due_date ? (
                          <>
                            <div>{fmtDue(l.due_date)}</div>
                            <div className={`td-muted reminder-when reminder-when--${l.reminder || 'none'}`}>{dueLabel(l)}</div>
                          </>
                        ) : (
                          <span className="td-muted">—</span>
                        )}
                      </td>
                      <td>
                        <span className={`status-chip status-chip--${l.reminder === 'overdue' ? 'overdue' : l.status}`}>
                          {l.status === 'closed' ? 'Settled' : l.reminder === 'overdue' ? 'Overdue' : 'Open'}
                        </span>
                      </td>
                      <td className="td-muted">{l.note || '—'}</td>
                      <td className="td-actions">
                        <button className="icon-btn" title="Open — repayments & history" onClick={() => setModal({ kind: 'detail', loan: l })}>
                          <BookOpen size={15} />
                        </button>
                        <button className="icon-btn" title="Record repayment" onClick={() => setModal({ kind: 'detail', loan: l })} disabled={l.remaining_balance <= 0}>
                          <Handshake size={15} />
                        </button>
                        <button className="icon-btn" title="Edit" onClick={() => setModal({ kind: 'edit', loan: l })}><Pencil size={15} /></button>
                        <button className="icon-btn icon-btn--danger" title="Delete" onClick={() => remove(l)}><Trash2 size={15} /></button>
                      </td>
                    </tr>
                  ))}
                  <tr className="ledger-total">
                    <td colSpan={3}>Total ({f.count} loan{f.count === 1 ? '' : 's'})</td>
                    <td className="td-num mono">{fmtMoney(f.amount)}</td>
                    <td className="td-num mono">{fmtMoney(f.repaid)}</td>
                    <td className={`td-num mono ${f.remaining > 0 ? 'amount-due' : 'amount-clear'}`}>{fmtMoney(f.remaining)}</td>
                    <td colSpan={4} className="td-muted">
                      {f.they_owe_you > 0 && `Owed to you ${fmtMoney(f.they_owe_you)}`}
                      {f.they_owe_you > 0 && f.you_owe_them > 0 && ' · '}
                      {f.you_owe_them > 0 && `You owe ${fmtMoney(f.you_owe_them)}`}
                    </td>
                  </tr>
                </>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {data.people.length > 0 && (
        <div className="card">
          <div className="card-title-row">
            <h2>By person</h2>
            <span className="ledger-count">{data.people.length} people</span>
          </div>
          <p className="ledger-note">Everyone you have ever lent to or borrowed from, with what is open right now. Click a name to see only their loans.</p>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Person</th>
                  <th>Phone</th>
                  <th className="th-num">Loans</th>
                  <th className="th-num">Open</th>
                  <th className="th-num">They owe you</th>
                  <th className="th-num">You owe them</th>
                  <th className="th-num">Net</th>
                  <th>Last loan</th>
                </tr>
              </thead>
              <tbody>
                {data.people.map((p) => (
                  <tr key={p.person_name}>
                    <td><button className="link-btn td-strong" onClick={() => { setPerson(p.person_name); setStatus('') }}>{p.person_name}</button></td>
                    <td className="mono td-muted">{p.person_phone || '—'}</td>
                    <td className="td-num mono">{p.loans}</td>
                    <td className="td-num mono">{p.open_loans}</td>
                    <td className="td-num mono amount-clear">{p.they_owe ? fmtMoney(p.they_owe) : '—'}</td>
                    <td className="td-num mono amount-due">{p.you_owe ? fmtMoney(p.you_owe) : '—'}</td>
                    <td className={`td-num mono td-strong ${p.net < 0 ? 'amount-due' : p.net > 0 ? 'amount-clear' : ''}`}>
                      {p.net === 0 ? '—' : `${p.net < 0 ? '−' : ''}${fmtMoney(Math.abs(p.net))}`}
                    </td>
                    <td className="td-muted">{fmtDay(p.last_loan)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {modal?.kind === 'new' && (
        <Modal title={modal.direction === 'given' ? 'Record money you lent' : 'Record money you borrowed'} onClose={() => setModal(null)}>
          <LoanForm defaultDirection={modal.direction} people={data.people} onCancel={() => setModal(null)} onSaved={() => { setModal(null); toast.success('Loan recorded.'); changed() }} />
        </Modal>
      )}
      {modal?.kind === 'edit' && (
        <Modal title="Edit loan" subtitle="Repayments already recorded stay as they are." onClose={() => setModal(null)}>
          <LoanForm initial={modal.loan} people={data.people} onCancel={() => setModal(null)} onSaved={() => { setModal(null); toast.success('Loan updated.'); changed() }} />
        </Modal>
      )}
      {modal?.kind === 'detail' && (
        <LoanDetailModal
          loan={modal.loan}
          onClose={() => setModal(null)}
          onChanged={() => changed()}
          onEdit={(loan) => setModal({ kind: 'edit', loan })}
          onDelete={remove}
        />
      )}
    </div>
  )
}
