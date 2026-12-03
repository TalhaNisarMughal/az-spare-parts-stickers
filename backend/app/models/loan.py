from datetime import datetime

from sqlalchemy import (
    CheckConstraint,
    Column,
    Date,
    DateTime,
    ForeignKey,
    Integer,
    Numeric,
    String,
    Text,
)
from sqlalchemy.orm import relationship

from ..database import Base


class Loan(Base):
    """A personal cash loan, kept apart from the business books.

    direction = "given"  -> the owner lent cash to someone (they owe the owner)
    direction = "taken"  -> the owner borrowed cash from someone (the owner owes them)

    Like bills and purchases it carries a running balance: `amount` is the
    principal handed over, `repaid_amount` what has come back so far (sum of
    LoanPayment rows), `remaining_balance` the rest. `due_date` is the agreed
    return day and drives the in-app reminders; it may be left empty.
    """

    __tablename__ = "loans"

    id = Column(Integer, primary_key=True, autoincrement=True)
    direction = Column(String(10), nullable=False, index=True)  # given | taken
    person_name = Column(String(255), nullable=False, index=True)
    person_phone = Column(String(50), nullable=True)
    amount = Column(Numeric(14, 2), nullable=False)
    repaid_amount = Column(Numeric(14, 2), nullable=False, default=0)
    remaining_balance = Column(Numeric(14, 2), nullable=False, default=0)
    status = Column(String(10), nullable=False, default="open", index=True)  # open | closed
    loan_date = Column(DateTime, default=datetime.utcnow, nullable=False, index=True)
    due_date = Column(Date, nullable=True, index=True)  # plain calendar day, may be in the future
    note = Column(Text, nullable=True)
    created_by = Column(String(255), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    last_modified = Column(DateTime, default=datetime.utcnow, nullable=False)

    payments = relationship(
        "LoanPayment",
        cascade="all, delete-orphan",
        backref="loan",
        order_by="LoanPayment.payment_date, LoanPayment.id",
    )

    __table_args__ = (
        CheckConstraint("amount > 0", name="ck_loans_amount_positive"),
        CheckConstraint("direction IN ('given','taken')", name="ck_loans_direction"),
        CheckConstraint("status IN ('open','closed')", name="ck_loans_status"),
    )


class LoanPayment(Base):
    """One repayment against a loan — in either direction, money moving back."""

    __tablename__ = "loan_payments"

    id = Column(Integer, primary_key=True, autoincrement=True)
    loan_id = Column(
        Integer, ForeignKey("loans.id", ondelete="CASCADE"), nullable=False, index=True
    )
    amount = Column(Numeric(14, 2), nullable=False)
    payment_date = Column(DateTime, default=datetime.utcnow, nullable=False)
    note = Column(Text, nullable=True)

    __table_args__ = (
        CheckConstraint("amount > 0", name="ck_loan_payments_amount_positive"),
    )
