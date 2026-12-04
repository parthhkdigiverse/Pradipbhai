from datetime import datetime
from typing import Optional, List, Dict, Any
from pydantic import BaseModel, ConfigDict

class InvoiceBase(BaseModel):
    invoice_number: str
    client_id: str
    job_ids: Optional[List[str]] = []
    custom_items: Optional[List[Dict[str, Any]]] = []
    subtotal: Optional[float] = 0.0
    tax: Optional[float] = 0.0
    total: Optional[float] = 0.0
    status: Optional[str] = "Unpaid"
    date: Optional[str] = None
    due_date: Optional[str] = None
    invoice_type: Optional[str] = "Tax"
    tax_rate: Optional[str] = "18"
    is_gst: Optional[bool] = False
    notes: Optional[str] = None

class InvoiceCreate(InvoiceBase):
    id: Optional[str] = None

class InvoiceUpdate(BaseModel):
    invoice_number: Optional[str] = None
    client_id: Optional[str] = None
    job_ids: Optional[List[str]] = None
    custom_items: Optional[List[Dict[str, Any]]] = None
    subtotal: Optional[float] = None
    tax: Optional[float] = None
    total: Optional[float] = None
    status: Optional[str] = None
    date: Optional[str] = None
    due_date: Optional[str] = None
    invoice_type: Optional[str] = None
    tax_rate: Optional[str] = None
    is_gst: Optional[bool] = None
    notes: Optional[str] = None

class InvoiceOut(InvoiceBase):
    id: str
    created_at: Optional[datetime] = None
    model_config = ConfigDict(from_attributes=True)
