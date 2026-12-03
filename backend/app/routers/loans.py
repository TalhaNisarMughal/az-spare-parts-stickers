"""Personal cash loans — kept apart from the business books. Admin only.

Two directions, one shape:

* **given** — the owner lent cash to someone; they owe it back.
* **taken** — the owner borrowed cash from someone; the owner owes it back.

Every loan carries a manual date, an optional agreed return day (due_date),
and a running balance that comes down as repayments are recorded, in the
same way bills and purchases do. Nothing here touches sales, purchases,
expenses or the dashboard's business figures.

Reminders are computed, not stored: an open loan whose due day has passed is
*overdue*; one whose due day falls within the next REMIND_DAYS is *due soon*.
The frontend asks for them on every visit (sidebar badge, Loans page,
Dashboard panel).
"""
from datetime import date, datetime, timedelta
from decimal import Decimal

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import or_
from sqlalchemy.orm import Session, joinedload

from ..core.deps import require_admin
from ..database import get_db
from ..models import Loan, LoanPayment, User
from ..schemas.loan import LoanIn, LoanPaymentIn
from ..utils.dates import local_day_to_utc, parse_day
from ..utils.serialize import f2, iso

router = APIRouter(prefix="/api/loans", tags=["loans"], dependencies=[Depends(require_admin)])

TWO = Decimal("0.01")
ZERO = Decimal("0.00")
REMIND_DAYS = 7  # "due soon" window


def d2(x) -> Decimal:
    return Decimal(str(x or 0)).quantize(TWO)


def _today_local(tz_offset: int) -> date:
    return (datetime.utcnow() - timedelta(minutes=tz_offset)).date()


def _parse_due(s: str | None) -> date | None:
    if not s or not s.strip():
        return None
    return parse_day(s).date()


# -------------------------------------------------------------- serialize
def loan_to_dict(l: Loan, today: date | None = None) -> dict:
    due = l.due_date
    days_left = (due - today).days if (due and today) else None
    reminder = None
    if l.status == "open" and days_left is not None:
        if days_left < 0:
            reminder = "overdue"
        elif days_left <= REMIND_DAYS:
            reminder = "due_soon"
    return {
        "id": l.id,
        "direction": l.direction,
        "person_name": l.person_name,
        "person_phone": l.person_phone,
        "amount": f2(l.amount),
        "repaid_amount": f2(l.repaid_amount),
        "remaining_balance": f2(l.remaining_balance),
        "status": l.status,
        "loan_date": iso(l.loan_date),
        "due_date": due.isoformat() if due else None,
        "days_left": days_left,
        "reminder": reminder,
        "note": l.note,
        "created_by": l.created_by,
        "created_at": iso(l.created_at),
        "last_modified": iso(l.last_modified),
        "payments": [
            {
                "id": p.id,
                "amount": f2(p.amount),
                "payment_date": iso(p.payment_date),
                "note": p.note,
            }
            for p in l.payments
        ],
    }


def _load(db: Session, loan_id: int) -> Loan:
    l = (
        db.query(Loan)
        .options(joinedload(Loan.payments))
        .filter(Loan.id == loan_id)
        .first()
    )
    if not l:
        raise HTTPException(404, "Loan not found.")
    return l


def _recalc(l: Loan) -> None:
    repaid = sum((d2(p.amount) for p in l.payments), ZERO)
    l.repaid_amount = repaid
    l.remaining_balance = (d2(l.amount) - repaid).quantize(TWO)
    l.status = "closed" if l.remaining_balance <= 0 else "open"
    l.last_modified = datetime.utcnow()


def _people(loans: list[Loan]) -> list[dict]:
    """Everyone a loan has ever been recorded with, grouped case-insensitively
    (latest spelling wins), with what is currently outstanding each way."""
    people: dict[str, dict] = {}
    for l in sorted(loans, key=lambda x: (x.loan_date, x.id)):
        key = l.person_name.strip().lower()
        row = people.setdefault(
            key,
            {
                "person_name": l.person_name.strip(),
                "person_phone": l.person_phone,
                "loans": 0,
                "open_loans": 0,
                "they_owe": ZERO,  # open balance on loans the owner gave
                "you_owe": ZERO,   # open balance on loans the owner took
                "last_loan": None,
            },
        )
        row["person_name"] = l.person_name.strip()
        if l.person_phone:
            row["person_phone"] = l.person_phone
        row["loans"] += 1
        if l.status == "open":
            row["open_loans"] += 1
            if l.direction == "given":
                row["they_owe"] += d2(l.remaining_balance)
            else:
                row["you_owe"] += d2(l.remaining_balance)
        row["last_loan"] = l.loan_date
    out = []
    for r in people.values():
        out.append(
            {
                **r,
                "they_owe": f2(r["they_owe"]),
                "you_owe": f2(r["you_owe"]),
                "net": f2(r["they_owe"] - r["you_owe"]),
                "last_loan": iso(r["last_loan"]),
            }
        )
    out.sort(key=lambda r: r["person_name"].lower())
    return out


def _summary(loans: list[Loan], today: date) -> dict:
    given = [l for l in loans if l.direction == "given"]
    taken = [l for l in loans if l.direction == "taken"]
    open_ = [l for l in loans if l.status == "open"]
    overdue = [l for l in open_ if l.due_date and l.due_date < today]
    soon = [
        l for l in open_
        if l.due_date and today <= l.due_date <= today + timedelta(days=REMIND_DAYS)
    ]
    they_owe = sum((d2(l.remaining_balance) for l in given if l.status == "open"), ZERO)
    you_owe = sum((d2(l.remaining_balance) for l in taken if l.status == "open"), ZERO)
    return {
        "loans": len(loans),
        "open_loans": len(open_),
        "closed_loans": len(loans) - len(open_),
        "given_total": f2(sum((d2(l.amount) for l in given), ZERO)),
        "given_repaid": f2(sum((d2(l.repaid_amount) for l in given), ZERO)),
        "they_owe_you": f2(they_owe),
        "taken_total": f2(sum((d2(l.amount) for l in taken), ZERO)),
        "taken_repaid": f2(sum((d2(l.repaid_amount) for l in taken), ZERO)),
        "you_owe_them": f2(you_owe),
        "net_position": f2(they_owe - you_owe),
        "overdue": len(overdue),
        "due_soon": len(soon),
        "overdue_they_owe": f2(sum((d2(l.remaining_balance) for l in overdue if l.direction == "given"), ZERO)),
        "overdue_you_owe": f2(sum((d2(l.remaining_balance) for l in overdue if l.direction == "taken"), ZERO)),
        "no_due_date": sum(1 for l in open_ if not l.due_date),
    }


# ------------------------------------------------------------------- list
@router.get("")
def list_loans(
    q: str | None = None,
    direction: str | None = Query(None, pattern="^(given|taken)$"),
    status: str | None = Query(None, pattern="^(open|closed)$"),
    person: str | None = None,
    reminder: str | None = Query(None, pattern="^(overdue|due_soon|any)$"),
    date_from: str | None = None,
    date_to: str | None = None,
    tz_offset: int = Query(0),
    db: Session = Depends(get_db),
):
    today = _today_local(tz_offset)
    everything = (
        db.query(Loan)
        .options(joinedload(Loan.payments))
        .order_by(Loan.loan_date.desc(), Loan.id.desc())
        .all()
    )

    offset = timedelta(minutes=tz_offset)
    start = parse_day(date_from) + offset if date_from else None
    end = parse_day(date_to) + timedelta(days=1) + offset if date_to else None
    needle = (q or "").strip().lower()
    person_key = (person or "").strip().lower()

    def keep(l: Loan) -> bool:
        if direction and l.direction != direction:
            return False
        if status and l.status != status:
            return False
        if person_key and l.person_name.strip().lower() != person_key:
            return False
        if start and l.loan_date < start:
            return False
        if end and l.loan_date >= end:
            return False
        if reminder:
            d = loan_to_dict(l, today)["reminder"]
            if reminder == "any" and d is None:
                return False
            if reminder != "any" and d != reminder:
                return False
        if needle:
            hay = " ".join(
                [l.person_name or "", l.person_phone or "", l.note or "", str(l.id)]
                + [p.note or "" for p in l.payments]
            ).lower()
            if needle not in hay:
                return False
        return True

    rows = [l for l in everything if keep(l)]
    shown = [loan_to_dict(l, today) for l in rows]

    return {
        "loans": shown,
        "filtered": {
            "count": len(shown),
            "amount": f2(sum((d2(l.amount) for l in rows), ZERO)),
            "repaid": f2(sum((d2(l.repaid_amount) for l in rows), ZERO)),
            "remaining": f2(sum((d2(l.remaining_balance) for l in rows), ZERO)),
            "they_owe_you": f2(sum((d2(l.remaining_balance) for l in rows if l.direction == "given"), ZERO)),
            "you_owe_them": f2(sum((d2(l.remaining_balance) for l in rows if l.direction == "taken"), ZERO)),
        },
        "summary": _summary(everything, today),
        "people": _people(everything),
        "today": today.isoformat(),
        "remind_days": REMIND_DAYS,
    }


@router.get("/reminders")
def reminders(tz_offset: int = Query(0), db: Session = Depends(get_db)):
    """Open loans that are overdue or due within the next week — for the
    sidebar badge, the Loans page banner and the Dashboard panel."""
    today = _today_local(tz_offset)
    horizon = today + timedelta(days=REMIND_DAYS)
    loans = (
        db.query(Loan)
        .options(joinedload(Loan.payments))
        .filter(Loan.status == "open", Loan.due_date.isnot(None), Loan.due_date <= horizon)
        .order_by(Loan.due_date, Loan.id)
        .all()
    )
    overdue = [loan_to_dict(l, today) for l in loans if l.due_date < today]
    soon = [loan_to_dict(l, today) for l in loans if l.due_date >= today]
    # Where the owner stands overall, for the dashboard panel.
    open_rows = db.query(Loan.direction, Loan.remaining_balance).filter(Loan.status == "open").all()
    they_owe = sum((d2(r.remaining_balance) for r in open_rows if r.direction == "given"), ZERO)
    you_owe = sum((d2(r.remaining_balance) for r in open_rows if r.direction == "taken"), ZERO)
    return {
        "today": today.isoformat(),
        "remind_days": REMIND_DAYS,
        "overdue": overdue,
        "due_soon": soon,
        "count": len(overdue) + len(soon),
        "overdue_count": len(overdue),
        "due_soon_count": len(soon),
        "open_loans": len(open_rows),
        "they_owe_you": f2(they_owe),
        "you_owe_them": f2(you_owe),
    }


# ----------------------------------------------------------------- create
@router.post("", status_code=201)
def create_loan(payload: LoanIn, user: User = Depends(require_admin), db: Session = Depends(get_db)):
    when = local_day_to_utc(payload.loan_date, payload.tz_offset)
    due = _parse_due(payload.due_date)
    if due and due < (when - timedelta(minutes=payload.tz_offset)).date():
        raise HTTPException(400, "The return date cannot be before the day the loan was given.")
    l = Loan(
        direction=payload.direction,
        person_name=payload.person_name.strip(),
        person_phone=(payload.person_phone or "").strip() or None,
        amount=d2(payload.amount),
        repaid_amount=ZERO,
        remaining_balance=d2(payload.amount),
        status="open",
        loan_date=when,
        due_date=due,
        note=(payload.note or "").strip() or None,
        created_by=user.full_name or user.email,
    )
    db.add(l)
    db.commit()
    return loan_to_dict(_load(db, l.id), _today_local(payload.tz_offset))


@router.get("/{loan_id}")
def get_loan(loan_id: int, tz_offset: int = Query(0), db: Session = Depends(get_db)):
    return loan_to_dict(_load(db, loan_id), _today_local(tz_offset))


@router.put("/{loan_id}")
def update_loan(loan_id: int, payload: LoanIn, db: Session = Depends(get_db)):
    l = _load(db, loan_id)
    if payload.loan_date:
        when = local_day_to_utc(payload.loan_date, payload.tz_offset)
        earliest = min((p.payment_date for p in l.payments), default=None)
        if earliest and when > earliest:
            raise HTTPException(
                400, "The loan date cannot be after a repayment that has already been recorded."
            )
        l.loan_date = when
    due = _parse_due(payload.due_date)
    if due and due < (l.loan_date - timedelta(minutes=payload.tz_offset)).date():
        raise HTTPException(400, "The return date cannot be before the day the loan was given.")
    amount = d2(payload.amount)
    repaid = sum((d2(p.amount) for p in l.payments), ZERO)
    if amount < repaid:
        raise HTTPException(
            400,
            f"Rs {repaid:,.2f} has already been repaid on this loan, so the amount cannot be "
            f"less than that.",
        )
    l.direction = payload.direction
    l.person_name = payload.person_name.strip()
    l.person_phone = (payload.person_phone or "").strip() or None
    l.amount = amount
    l.due_date = due
    l.note = (payload.note or "").strip() or None
    _recalc(l)
    db.commit()
    return loan_to_dict(_load(db, loan_id), _today_local(payload.tz_offset))


@router.delete("/{loan_id}")
def delete_loan(loan_id: int, db: Session = Depends(get_db)):
    l = _load(db, loan_id)
    db.delete(l)
    db.commit()
    return {"ok": True}


# ------------------------------------------------------------- repayments
@router.post("/{loan_id}/payments", status_code=201)
def add_payment(loan_id: int, payload: LoanPaymentIn, db: Session = Depends(get_db)):
    l = _load(db, loan_id)
    amount = d2(payload.amount)
    remaining = d2(l.remaining_balance)
    if remaining <= 0:
        raise HTTPException(400, "This loan is already fully repaid.")
    if amount > remaining:
        raise HTTPException(
            400,
            f"Rs {amount:,.2f} is more than the Rs {remaining:,.2f} still outstanding. "
            "Enter the remaining balance or less.",
        )
    when = local_day_to_utc(payload.payment_date, payload.tz_offset)
    if when < l.loan_date:
        raise HTTPException(400, "A repayment cannot be dated before the loan itself.")
    l.payments.append(
        LoanPayment(amount=amount, payment_date=when, note=(payload.note or "").strip() or None)
    )
    _recalc(l)
    db.commit()
    return loan_to_dict(_load(db, loan_id), _today_local(payload.tz_offset))


@router.delete("/{loan_id}/payments/{payment_id}")
def undo_payment(loan_id: int, payment_id: int, tz_offset: int = Query(0), db: Session = Depends(get_db)):
    l = _load(db, loan_id)
    pay = next((p for p in l.payments if p.id == payment_id), None)
    if not pay:
        raise HTTPException(404, "That repayment was not found on this loan.")
    l.payments.remove(pay)
    db.flush()
    _recalc(l)
    db.commit()
    return loan_to_dict(_load(db, loan_id), _today_local(tz_offset))
