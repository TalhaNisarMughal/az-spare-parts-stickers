import { Pencil, Trash2, Undo2 } from 'lucide-react'
import { useState } from 'react'
import api, { apiError, fmtDay, fmtMoney, todayISO, tzOffset } from '../../api/client'
import { useToast } from '../../context/ToastContext'
import DateField from '../DateField'
import Modal from '../Modal'
import { DIRECTIONS } from './LoanForm'

/** "16 Oct 2026" from a plain YYYY-MM-DD, read as a local calendar day. */
export const fmtDue = (day) => (day ? fmtDay(`${day}T00:00:00`) : '—')

export function dueLabel(loan) {
  if (!loan.due_date) return 'No return date agreed'
  if (loan.status === 'closed') return `Was due ${fmtDue(loan.due_date)}`
  const d = loan.days_left
  if (d < 0) return `${Math.abs(d)} day${Math.abs(d) === 1 ? '' : 's'} overdue`
  if (d === 0) return 'Due today'
  if (d === 1) return 'Due tomorrow'
  return `Due in ${d} days`
}

/**
 * One loan in full: who, how much, when, the repayments so far, and a form to
 * record the next one. Repayments can be undone; the loan itself edited or
 * deleted from here.
 */
export default function LoanDetailModal({ loan: initialLoan, onClose, onChanged, onEdit, onDelete }) {
  const toast = useToast()
  const [loan, setLoan] = useState(initialLoan)
  const [amount, setAmount] = useState('')
  const [date, setDate] = useState(todayISO())
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const dir = DIRECTIONS.find((d) => d.key === loan.direction)
  const given = loan.direction === 'given'
  const open = loan.status === 'open'
  const val = Number(amount)
  const valid = !Number.isNaN(val) && val > 0 && val <= loan.remaining_balance

  const apply = (updated) => {
    setLoan(updated)
    onChanged(updated)
  }

  const repay = async (e) => {
    e.preventDefault()
    setError('')
    if (Number.isNaN(val) || val <= 0) return setError('Enter an amount greater than 0.')
    if (val > loan.remaining_balance) return setError(`That is more than the ${fmtMoney(loan.remaining_balance)} still outstanding.`)
    setBusy(true)
    try {
      const { data } = await api.post(`/loans/${loan.id}/payments`, { amount: val, payment_date: date, note: note || null, tz_offset: tzOffset() })
      apply(data)
      setAmount('')
      setNote('')
      toast.success(data.status === 'closed' ? 'Repaid in full — loan closed.' : 'Repayment recorded.')
    } catch (err) {
      setError(apiError(err))
    } finally {
      setBusy(false)
    }
  }

  const undo = async (p) => {
    if (!window.confirm(`Undo the repayment of ${fmtMoney(p.amount)} on ${fmtDay(p.payment_date)}?`)) return
    try {
      const { data } = await api.delete(`/loans/${loan.id}/payments/${p.id}`, { params: { tz_offset: tzOffset() } })
      apply(data)
      toast.success('Repayment undone.')
    } catch (err) {
      toast.error(apiError(err))
    }
  }

  return (
    <Modal
      title={`${given ? 'Lent to' : 'Borrowed from'} ${loan.person_name}`}
      subtitle={`${dir.label} · ${fmtDay(loan.loan_date)}${loan.person_phone ? ` · ${loan.person_phone}` : ''}`}
      onClose={onClose}
      wide
    >
      <div className="pay-summary">
        <div>
          <span>Loan amount</span>
          <strong className="mono">{fmtMoney(loan.amount)}</strong>
        </div>
        <div>
          <span>Repaid so far</span>
          <strong className="mono">{fmtMoney(loan.repaid_amount)}</strong>
        </div>
        <div className={open ? 'due' : 'clear'}>
          <span>{open ? (given ? 'They still owe' : 'You still owe') : 'Settled'}</span>
          <strong className="mono">{fmtMoney(loan.remaining_balance)}</strong>
        </div>
      </div>

      <div className={`loan-due-line loan-due-line--${loan.reminder || (open ? 'ok' : 'closed')}`}>
        <span>
          <b>{dueLabel(loan)}</b>
          {loan.due_date && ` · return date ${fmtDue(loan.due_date)}`}
        </span>
        <span className="loan-detail-actions">
          <button className="btn btn-ghost btn-sm" onClick={() => onEdit(loan)}><Pencil size={14} /> Edit</button>
          <button className="btn btn-ghost btn-sm btn-danger-text" onClick={() => onDelete(loan)}><Trash2 size={14} /> Delete</button>
        </span>
      </div>
      {loan.note && <p className="field-note loan-note">{loan.note}</p>}

      {open && (
        <form onSubmit={repay} className="form-grid loan-repay-form">
          {error && <div className="form-error-banner span-2">{error}</div>}
          <label className="field">
            <span>{given ? 'Amount they returned (Rs) *' : 'Amount you returned (Rs) *'}</span>
            <input type="number" min="0.01" step="0.01" max={loan.remaining_balance} value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus />
            <small className="field-note">
              <button type="button" className="link-btn" onClick={() => setAmount(String(loan.remaining_balance))}>
                Settle the whole balance ({fmtMoney(loan.remaining_balance)})
              </button>
            </small>
          </label>
          <DateField label="Date returned" value={date} onChange={setDate} />
          <label className="field span-2">
            <span>Note</span>
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional — e.g. cash, bank transfer" />
          </label>
          <div className="form-actions span-2">
            <button className="btn btn-primary" disabled={busy || !valid}>{busy ? 'Saving…' : 'Record repayment'}</button>
          </div>
        </form>
      )}

      <h4 className="pay-history-title">Repayment history</h4>
      {loan.payments.length === 0 ? (
        <p className="field-note">Nothing has been returned yet.</p>
      ) : (
        <div className="table-wrap">
          <table className="items-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Note</th>
                <th className="th-num">Amount</th>
                <th className="th-num">Left after</th>
                <th className="th-actions" />
              </tr>
            </thead>
            <tbody>
              {(() => {
                let running = loan.amount
                return loan.payments.map((p) => {
                  running = Math.round((running - p.amount) * 100) / 100
                  return (
                    <tr key={p.id}>
                      <td className="td-muted">{fmtDay(p.payment_date)}</td>
                      <td className="td-muted">{p.note || '—'}</td>
                      <td className="td-num mono amount-clear">{fmtMoney(p.amount)}</td>
                      <td className={`td-num mono ${running > 0 ? 'amount-due' : 'amount-clear'}`}>{fmtMoney(running)}</td>
                      <td className="td-actions">
                        <button className="icon-btn" title="Undo this repayment" onClick={() => undo(p)}><Undo2 size={15} /></button>
                      </td>
                    </tr>
                  )
                })
              })()}
            </tbody>
          </table>
        </div>
      )}
    </Modal>
  )
}
