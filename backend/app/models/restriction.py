from typing import Any, Dict


def restriction_doc_to_dict(doc: Dict[str, Any] | None) -> Dict[str, Any]:
    src = doc or {}
    return {
        "id": src.get("id") or "default",
        "ipWhitelist": src.get("ip_whitelist") or [],
        "enableTimeRestrictions": bool(src.get("enable_time_restrictions", False)),
        "startTime": src.get("start_time") or "09:00",
        "endTime": src.get("end_time") or "18:00",
        "enableGeoRestrictions": bool(src.get("enable_geo_restrictions", False)),
        "allowedPincodes": src.get("allowed_pincodes") or [],
    }
