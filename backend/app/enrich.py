"""
Attach patient names to API rows so list screens never need to download the
whole patient table just to label rows (the patient list endpoint is paged, so
that approach silently broke past the first page).
"""
from typing import Iterable, List, Type, TypeVar

from pydantic import BaseModel
from sqlalchemy.orm import Session

from app import models

T = TypeVar("T", bound=BaseModel)


def with_patient_names(
    db: Session,
    rows: Iterable,
    schema: Type[T],
    id_attr: str = "patient_id",
    name_field: str = "patient_name",
    phone_field: str = "patient_phone",
) -> List[T]:
    rows = list(rows)
    ids = {getattr(r, id_attr) for r in rows if getattr(r, id_attr, None)}
    patients = {
        p.id: p for p in db.query(models.Patient).filter(models.Patient.id.in_(ids))
    } if ids else {}
    out = []
    for r in rows:
        item = schema.model_validate(r)
        p = patients.get(getattr(r, id_attr, None))
        if p is not None:
            if name_field in schema.model_fields:
                setattr(item, name_field, p.full_name)
            if phone_field in schema.model_fields:
                setattr(item, phone_field, p.phone)
        out.append(item)
    return out


def doctor_names(db: Session, ids: Iterable[str]) -> dict:
    ids = {i for i in ids if i}
    return {u.id: u.name for u in db.query(models.User).filter(models.User.id.in_(ids))} if ids else {}


def contains_pattern(term: str) -> str:
    """A LIKE pattern matching `term` anywhere, with % and _ taken literally
    (so searching "50%" or "a_b" doesn't match everything). Use with escape="\\"."""
    escaped = term.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return f"%{escaped}%"
