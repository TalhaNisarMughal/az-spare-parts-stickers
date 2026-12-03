import { useState } from 'react'
import api, { apiError, toDayInput, todayISO, tzOffset } from '../../api/client'
import DateField from '../DateField'

export const DIRECTIONS = [
  { key: 'given', label: 'I lent money', short: 'Lent', hint: 'They owe me' },
  { key: 'taken', label: 'I borrowed money', short: 'Borrowed', hint: 'I owe them' },
]

/** Add or edit a personal loan. `people` feeds the name autocomplete. */
export default function LoanForm({ initial, people = [], defaultDirection = 'given', onSaved, onCancel }) {
  const editing = Boolean(initial)
  const [direction, setDirection] = useState(initial?.direction || defaultDirection)
  const [name, setName] = useState(initial?.person_name || '')
  const [phone, setPhone] = useState(initial?.person_phone || '')
  const [amount, setAmount] = useState(initial ? String(initial.amount) : '')
  const [date, setDate] = useState(initial ? toDayInput(initial.loan_date) : todayISO())
  const [due, setDue] = useState(initial?.due_date || '')
  const [note, setNote] = useState(initial?.note || '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const pickPerson = (value) => {
    setName(value)
    const known = people.find((p) => p.person_name.toLowerCase() === value.trim().toLowerCase())
    if (known?.person_phone && !phone) setPhone(known.person_phone)
  }

  const submit = async (e) => {
    e.preventDefault()
    setError('')
    if (!name.trim()) return setError('Enter the name of the person.')
    const val = Number(amount)
    if (Number.isNaN(val) || val <= 0 || amount === '') return setError('Enter the cash amount.')
    if (due && due < date) return setError('The return date cannot be before the loan date.')
    setBusy(true)
    try {
      const payload = {
        direction,
        person_name: name.trim(),
        person_phone: phone.trim() || null,
        amount: val,
        loan_date: date,
        due_date: due || null,
        note: note.trim() || null,
        tz_offset: tzOffset(),
      }
      const { data } = editing ? await api.put(`/loans/${initial.id}`, payload) : await api.post('/loans', payload)
      onSaved(data)
    } catch (err) {
      setError(apiError(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="form-grid">
      {error && <div className="form-error-banner span-2">{error}</div>}

      <div className="span-2 radio-row loan-direction">
        {DIRECTIONS.map((d) => (
          <label key={d.key} className={`radio-pill loan-pill loan-pill--${d.key} ${direction === d.key ? 'is-on' : ''}`}>
            <input type="radio" name="direction" value={d.key} checked={direction === d.key} onChange={() => setDirection(d.key)} />
            <span>
              <strong>{d.label}</strong>
              <small>{d.hint}</small>
            </span>
          </label>
        ))}
      </div>

      <label className="field">
        <span>{direction === 'given' ? 'Who took the money? *' : 'Who gave the money? *'}</span>
        <input list="loan-people" value={name} onChange={(e) => pickPerson(e.target.value)} placeholder="Name of the person" autoFocus={!editing} />
        <datalist id="loan-people">
          {people.map((p) => (
            <option key={p.person_name} value={p.person_name} />
          ))}
        </datalist>
      </label>
      <label className="field">
        <span>Phone</span>
        <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Optional" />
      </label>

      <label className="field">
        <span>Amount (Rs) *</span>
        <input type="number" min="0.01" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} />
        {editing && initial.repaid_amount > 0 && (
          <small className="field-note">Rs {initial.repaid_amount} already repaid — the amount cannot go below that.</small>
        )}
      </label>
      <DateField label={direction === 'given' ? 'Date given' : 'Date received'} value={date} onChange={setDate} />

      <DateField
        label="To be returned by"
        value={due}
        onChange={setDue}
        required={false}
        allowFuture
        min={date || undefined}
        note="Optional — sets the reminder. Leave empty if no date was agreed."
      />
      <label className="field">
        <span>Note</span>
        <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional — e.g. for his shop rent" />
      </label>

      <div className="form-actions span-2">
        <button type="button" className="btn btn-ghost" onClick={onCancel}>Cancel</button>
        <button className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : editing ? 'Save changes' : 'Record loan'}</button>
      </div>
    </form>
  )
}
