from fastapi import APIRouter, Depends, HTTPException
from pymongo.asynchronous.database import AsyncDatabase
from typing import List, Optional
from pydantic import BaseModel

from app.database import COLL_PRODUCTS, get_db
from app.db_utils import ci_exact_regex, delete_doc, find_all_docs, find_one_doc, insert_doc, update_doc
from app.models.staff import Staff
from app.api.deps import require_permission

router = APIRouter(prefix="/products", tags=["Products"])


class ProductBase(BaseModel):
    id: str
    name: str
    description: Optional[str] = None
    type: str = "Designing"
    price: Optional[float] = None
    estimated_time: Optional[float] = None
    estimated_time_unit: Optional[str] = "Hours"
    estimatedTime: Optional[float] = None
    estimatedTimeUnit: Optional[str] = "Hours"


class ProductCreate(ProductBase):
    pass


class ProductUpdate(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None
    type: Optional[str] = None
    price: Optional[float] = None
    estimated_time: Optional[float] = None
    estimated_time_unit: Optional[str] = None
    estimatedTime: Optional[float] = None
    estimatedTimeUnit: Optional[str] = None


class ProductOut(ProductBase):
    class Config:
        from_attributes = True


@router.get("", response_model=List[ProductOut])
async def get_products(db: AsyncDatabase = Depends(get_db)):
    return await find_all_docs(db, COLL_PRODUCTS, entity="products")


@router.post("", response_model=ProductOut, status_code=201)
async def create_product(
    product: ProductCreate,
    db: AsyncDatabase = Depends(get_db),
    _: Staff = Depends(require_permission("Manage Products")),
):
    clean_name = product.name.strip()
    dump = product.model_dump(exclude={"estimatedTime", "estimatedTimeUnit"})
    dump["name"] = clean_name
    est_time = product.estimated_time if product.estimated_time is not None else product.estimatedTime
    est_unit = product.estimated_time_unit or product.estimatedTimeUnit or "Hours"
    dump["estimated_time"] = est_time
    dump["estimated_time_unit"] = est_unit

    if await find_one_doc(db, COLL_PRODUCTS, {"id": product.id}, entity="product"):
        raise HTTPException(status_code=400, detail="Product ID already exists")

    duplicate = await find_one_doc(
        db,
        COLL_PRODUCTS,
        {"name": ci_exact_regex(clean_name), "type": product.type},
        entity="product",
    )
    if duplicate:
        raise HTTPException(
            status_code=400,
            detail=f"A product named '{clean_name}' with type '{product.type}' already exists.",
        )

    return await insert_doc(db, COLL_PRODUCTS, dump, entity="product", conflict_detail="Product ID already exists")


@router.put("/{product_id}", response_model=ProductOut)
async def update_product(
    product_id: str,
    product_data: ProductUpdate,
    db: AsyncDatabase = Depends(get_db),
    _: Staff = Depends(require_permission("Manage Products")),
):
    db_product = await find_one_doc(db, COLL_PRODUCTS, {"id": product_id}, entity="product")
    if not db_product:
        raise HTTPException(status_code=404, detail="Product not found")

    new_name = product_data.name.strip() if product_data.name is not None else db_product["name"]
    new_type = product_data.type if product_data.type is not None else db_product.get("type", "Designing")

    duplicate = await find_one_doc(
        db,
        COLL_PRODUCTS,
        {"id": {"$ne": product_id}, "name": ci_exact_regex(new_name), "type": new_type},
        entity="product",
    )
    if duplicate:
        raise HTTPException(
            status_code=400,
            detail=f"A product named '{new_name}' with type '{new_type}' already exists.",
        )

    dump = product_data.model_dump(exclude_unset=True)
    if "name" in dump and dump["name"] is not None:
        dump["name"] = dump["name"].strip()
    if "estimatedTime" in dump and "estimated_time" not in dump:
        dump["estimated_time"] = dump.pop("estimatedTime")
    else:
        dump.pop("estimatedTime", None)

    if "estimatedTimeUnit" in dump and "estimated_time_unit" not in dump:
        dump["estimated_time_unit"] = dump.pop("estimatedTimeUnit")
    else:
        dump.pop("estimatedTimeUnit", None)

    return await update_doc(db, COLL_PRODUCTS, {"id": product_id}, dump, entity="product")


@router.delete("/{product_id}")
async def delete_product(
    product_id: str,
    db: AsyncDatabase = Depends(get_db),
    _: Staff = Depends(require_permission("Manage Products")),
):
    deleted = await delete_doc(db, COLL_PRODUCTS, {"id": product_id}, entity="product")
    if not deleted:
        raise HTTPException(status_code=404, detail="Product not found")
    return {"message": "Product deleted successfully"}
