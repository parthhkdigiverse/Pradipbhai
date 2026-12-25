from fastapi import APIRouter, Depends
from pymongo.asynchronous.database import AsyncDatabase
from typing import Dict, Optional
from pydantic import BaseModel

from app.database import COLL_PERMISSIONS, get_db
from app.db_utils import find_all_docs, find_one_doc, upsert_doc
from app.models.staff import Staff
from app.api.deps import require_permission

router = APIRouter()

DEFAULT_PERMISSIONS: Dict[str, Dict[str, bool]] = {
    'Admin': {
        'View Dashboard': True, 'View Metrics': True, 'Export Data': True,
        'View Projects': True, 'Create/Edit Projects': True,
        'View Jobs': True, 'Create Job': True, 'Edit Job': True, 'Delete Job': True,
        'View Catalog': True, 'Manage Products': True,
        'View Vendors': True, 'Manage Vendors': True,
        'View Staff': True, 'Create/Edit Staff': True, 'Delete Staff': True,
        'View Attendance': True, 'Punch In/Out': True,
        'View Work Logs': True, 'Add Work Log': True,
        'View Daily Progress': True, 'Verify & Rate Reports': True,
        'View Employee of the Month': True, 'Evaluate Employee of the Month': True,
        'View Payroll': True, 'Manage Payroll': True,
        'View Leaves': True, 'Apply Leave': True, 'Approve/Reject Leaves': True,
        'View Holidays': True, 'Manage Holidays': True,
        'View Clients': True, 'Create/Edit Clients': True, 'Delete Clients': True,
        'View Leads': True, 'Create/Edit Leads': True, 'Delete Leads': True,
        'View Social Media': True, 'Manage Social Posts': True,
        'View Invoices': True, 'Create/Edit Invoices': True, 'Delete Invoices': True,
        'Access Chat': True,
        'View Reports': True, 'Export Reports': True,
        'View Security': True, 'Edit Permissions': True,
        'View Settings': True, 'Change System Settings': True
    },
    'Manager': {
        'View Dashboard': True, 'View Metrics': True, 'Export Data': True,
        'View Projects': True, 'Create/Edit Projects': True,
        'View Jobs': True, 'Create Job': True, 'Edit Job': True, 'Delete Job': False,
        'View Catalog': True, 'Manage Products': True,
        'View Vendors': True, 'Manage Vendors': True,
        'View Staff': True, 'Create/Edit Staff': True, 'Delete Staff': False,
        'View Attendance': True, 'Punch In/Out': True,
        'View Work Logs': True, 'Add Work Log': True,
        'View Daily Progress': True, 'Verify & Rate Reports': True,
        'View Employee of the Month': True, 'Evaluate Employee of the Month': True,
        'View Payroll': True, 'Manage Payroll': True,
        'View Leaves': True, 'Apply Leave': True, 'Approve/Reject Leaves': True,
        'View Holidays': True, 'Manage Holidays': True,
        'View Clients': True, 'Create/Edit Clients': True, 'Delete Clients': False,
        'View Leads': True, 'Create/Edit Leads': True, 'Delete Leads': False,
        'View Social Media': True, 'Manage Social Posts': True,
        'View Invoices': True, 'Create/Edit Invoices': True, 'Delete Invoices': False,
        'Access Chat': True,
        'View Reports': True, 'Export Reports': True,
        'View Security': False, 'Edit Permissions': False,
        'View Settings': False, 'Change System Settings': False
    },
    'Employee': {
        'View Dashboard': True, 'View Metrics': True, 'Export Data': False,
        'View Projects': True, 'Create/Edit Projects': False,
        'View Jobs': True, 'Create Job': False, 'Edit Job': False, 'Delete Job': False,
        'View Catalog': True, 'Manage Products': False,
        'View Vendors': False, 'Manage Vendors': False,
        'View Staff': False, 'Create/Edit Staff': False, 'Delete Staff': False,
        'View Attendance': True, 'Punch In/Out': True,
        'View Work Logs': True, 'Add Work Log': True,
        'View Daily Progress': True, 'Verify & Rate Reports': False,
        'View Employee of the Month': True, 'Evaluate Employee of the Month': False,
        'View Payroll': False, 'Manage Payroll': False,
        'View Leaves': True, 'Apply Leave': True, 'Approve/Reject Leaves': False,
        'View Holidays': True, 'Manage Holidays': False,
        'View Clients': False, 'Create/Edit Clients': False, 'Delete Clients': False,
        'View Leads': False, 'Create/Edit Leads': False, 'Delete Leads': False,
        'View Social Media': False, 'Manage Social Posts': False,
        'View Invoices': False, 'Create/Edit Invoices': False, 'Delete Invoices': False,
        'Access Chat': True,
        'View Reports': False, 'Export Reports': False,
        'View Security': False, 'Edit Permissions': False,
        'View Settings': False, 'Change System Settings': False
    }
}


class TogglePermissionRequest(BaseModel):
    role: str
    action: str
    allowed: Optional[bool] = None


@router.get("")
async def get_permissions(db: AsyncDatabase = Depends(get_db)):
    records = await find_all_docs(db, COLL_PERMISSIONS, entity="permissions")
    output = {role: dict(actions) for role, actions in DEFAULT_PERMISSIONS.items()}
    for item in records:
        role = item.get("role")
        action = item.get("action")
        if role and action:
            if role not in output:
                output[role] = {}
            output[role][action] = bool(item.get("allowed"))
    return output


@router.post("/toggle")
async def toggle_permission(
    payload: TogglePermissionRequest,
    db: AsyncDatabase = Depends(get_db),
    _current_user: Staff = Depends(require_permission("Edit Permissions")),
):
    perm_id = f"perm-{payload.role}-{payload.action.replace(' ', '-').replace('/', '-')}"
    record = await find_one_doc(db, COLL_PERMISSIONS, {"id": perm_id}, entity="permission")

    if record is not None:
        new_val = not bool(record.get("allowed")) if payload.allowed is None else bool(payload.allowed)
    else:
        current_default = DEFAULT_PERMISSIONS.get(payload.role, {}).get(payload.action, False)
        new_val = not current_default if payload.allowed is None else bool(payload.allowed)

    await upsert_doc(
        db,
        COLL_PERMISSIONS,
        {"id": perm_id},
        {
            "id": perm_id,
            "role": payload.role,
            "action": payload.action,
            "allowed": new_val,
        },
        pk_value=perm_id,
        entity="permission",
    )
    return await get_permissions(db)
