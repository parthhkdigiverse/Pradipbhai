from types import SimpleNamespace
from typing import Any, Dict


class Staff(SimpleNamespace):
    """Lightweight attribute wrapper for Staff documents returned by MongoDB."""

    @classmethod
    def from_doc(cls, doc: Dict[str, Any]) -> "Staff":
        defaults: Dict[str, Any] = {
            "id": "",
            "name": "",
            "role": "Employee",
            "email": None,
            "phone": None,
            "department": None,
            "address": None,
            "avatar_url": None,
            "status": "Active",
            "join_date": None,
            "base_salary": 0.0,
            "password": None,
            "encrypted_password": None,
            "permissions": None,
            "office_start_time": None,
            "office_end_time": None,
            "created_at": None,
        }
        defaults.update(doc)
        return cls(**defaults)
