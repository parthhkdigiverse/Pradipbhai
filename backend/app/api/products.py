from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func
from typing import List, Optional
from pydantic import BaseModel

from app.database import get_db
from app.db_utils import commit_with_handling, run_read_with_db_retry, run_with_db_retry
from app.models.product import Product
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
async def get_products(db: AsyncSession = Depends(get_db)):
    async def _fetch(session: AsyncSession):
        result = await session.execute(select(Product))
        return result.scalars().all()

    return await run_read_with_db_retry(db, _fetch)


@router.post("", response_model=ProductOut, status_code=201)
async def create_product(
    product: ProductCreate,
    db: AsyncSession = Depends(get_db),
    _: Staff = Depends(require_permission("Manage Products")),
):
    clean_name = product.name.strip()
    dump = product.model_dump(exclude={'estimatedTime', 'estimatedTimeUnit'})
    dump['name'] = clean_name
    est_time = product.estimated_time if product.estimated_time is not None else product.estimatedTime
    est_unit = product.estimated_time_unit or product.estimatedTimeUnit or "Hours"
    dump['estimated_time'] = est_time
    dump['estimated_time_unit'] = est_unit

    async def _create(session: AsyncSession) -> dict:
        existing = await session.execute(select(Product).where(Product.id == product.id))
        if existing.scalar_one_or_none():
            raise HTTPException(status_code=400, detail="Product ID already exists")

        # Check duplicate name + type (case-insensitive name match)
        duplicate = await session.execute(
            select(Product).where(
                func.lower(Product.name) == clean_name.lower(),
                Product.type == product.type
            )
        )
        if duplicate.scalar_one_or_none():
            raise HTTPException(
                status_code=400,
                detail=f"A product named '{clean_name}' with type '{product.type}' already exists."
            )

        db_product = Product(**dump)
        session.add(db_product)
        await session.commit()
        await session.refresh(db_product)
        return ProductOut.model_validate(db_product).model_dump()

    return await run_with_db_retry(db, _create, entity="product")

@router.put("/{product_id}", response_model=ProductOut)
async def update_product(
    product_id: str,
    product_data: ProductUpdate,
    db: AsyncSession = Depends(get_db),
    _: Staff = Depends(require_permission("Manage Products")),
):
    result = await db.execute(select(Product).where(Product.id == product_id))
    db_product = result.scalar_one_or_none()
    if not db_product:
        raise HTTPException(status_code=404, detail="Product not found")
    
    new_name = product_data.name.strip() if product_data.name is not None else db_product.name
    new_type = product_data.type if product_data.type is not None else db_product.type

    # Check duplicate name + type for other products
    duplicate = await db.execute(
        select(Product).where(
            Product.id != product_id,
            func.lower(Product.name) == new_name.lower(),
            Product.type == new_type
        )
    )
    if duplicate.scalar_one_or_none():
        raise HTTPException(
            status_code=400,
            detail=f"A product named '{new_name}' with type '{new_type}' already exists."
        )

    dump = product_data.model_dump(exclude_unset=True)
    if 'estimatedTime' in dump and 'estimated_time' not in dump:
        dump['estimated_time'] = dump.pop('estimatedTime')
    else:
        dump.pop('estimatedTime', None)

    if 'estimatedTimeUnit' in dump and 'estimated_time_unit' not in dump:
        dump['estimated_time_unit'] = dump.pop('estimatedTimeUnit')
    else:
        dump.pop('estimatedTimeUnit', None)

    for key, value in dump.items():
        setattr(db_product, key, value)
    
    await commit_with_handling(db, entity="product", refresh_obj=db_product)
    return db_product

@router.delete("/{product_id}")
async def delete_product(
    product_id: str,
    db: AsyncSession = Depends(get_db),
    _: Staff = Depends(require_permission("Manage Products")),
):
    result = await db.execute(select(Product).where(Product.id == product_id))
    db_product = result.scalar_one_or_none()
    if not db_product:
        raise HTTPException(status_code=404, detail="Product not found")
    
    await db.delete(db_product)
    await commit_with_handling(db, entity="product", conflict_status=409)
    return {"message": "Product deleted successfully"}
