from typing import Literal, Optional

from pydantic import BaseModel, Field

from .common import DateStr

Direction = Literal["given", "taken"]


class LoanIn(BaseModel):
    direction: Direction
    person_name: str = Field(min_length=1, max_length=255)
    person_phone: Optional[str] = Field(default=None, max_length=50)
    amount: float = Field(gt=0)
    loan_date: DateStr = None
    due_date: Optional[str] = None  # YYYY-MM-DD; unlike other dates it may be in the future
    note: Optional[str] = None
    tz_offset: int = 0


class LoanPaymentIn(BaseModel):
    amount: float = Field(gt=0)
    payment_date: DateStr = None
    note: Optional[str] = None
    tz_offset: int = 0
