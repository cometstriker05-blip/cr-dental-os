from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.database import get_db
from app import models, schemas
from app.auth import get_current_user, require_roles

router = APIRouter(prefix="/api/inventory", tags=["inventory"])

STAFF_ROLES = (models.UserRole.ADMIN, models.UserRole.RECEPTIONIST, models.UserRole.DOCTOR)


# ---------- Vendors ----------
@router.post("/vendors", response_model=schemas.VendorOut)
def create_vendor(
    payload: schemas.VendorCreate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(models.UserRole.ADMIN)),
):
    vendor = models.Vendor(**payload.model_dump())
    db.add(vendor)
    db.commit()
    db.refresh(vendor)
    return vendor


@router.get("/vendors", response_model=List[schemas.VendorOut])
def list_vendors(db: Session = Depends(get_db), current_user: models.User = Depends(get_current_user)):
    return db.query(models.Vendor).filter(models.Vendor.is_active == True).all()


# ---------- Items ----------
@router.post("/items", response_model=schemas.InventoryItemOut)
def create_item(
    payload: schemas.InventoryItemCreate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(*STAFF_ROLES)),
):
    item = models.InventoryItem(**payload.model_dump())
    db.add(item)
    db.commit()
    db.refresh(item)
    return item


@router.get("/items", response_model=List[schemas.InventoryItemOut])
def list_items(
    low_stock_only: bool = False,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    q = db.query(models.InventoryItem)
    items = q.all()
    if low_stock_only:
        items = [i for i in items if i.quantity_on_hand <= i.reorder_threshold]
    return items


@router.post("/movements", response_model=schemas.StockMovementOut)
def record_movement(
    payload: schemas.StockMovementCreate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(*STAFF_ROLES)),
):
    item = db.query(models.InventoryItem).filter(models.InventoryItem.id == payload.item_id).first()
    if not item:
        raise HTTPException(status_code=404, detail="Inventory item not found")

    if payload.movement_type != models.StockMovementType.ADJUST and payload.quantity <= 0:
        raise HTTPException(status_code=400, detail="Quantity must be more than zero")
    if payload.movement_type in (models.StockMovementType.CONSUME, models.StockMovementType.RETURN):
        if payload.quantity > item.quantity_on_hand:
            raise HTTPException(
                status_code=400,
                detail=f"Only {item.quantity_on_hand:g} {item.unit} of {item.name} left — update the count with Add first if that's wrong",
            )
        item.quantity_on_hand -= payload.quantity
    elif payload.movement_type == models.StockMovementType.RECEIVE:
        item.quantity_on_hand += payload.quantity
    elif payload.movement_type == models.StockMovementType.ADJUST:
        # ADJUST quantity is the signed delta (can be negative)
        item.quantity_on_hand += payload.quantity

    movement = models.StockMovement(**payload.model_dump(), recorded_by=current_user.id)
    db.add(movement)
    db.commit()
    db.refresh(movement)
    return movement


# ---------- Purchase Orders ----------
@router.post("/purchase-orders", response_model=schemas.PurchaseOrderOut)
def create_purchase_order(
    payload: schemas.PurchaseOrderCreate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(models.UserRole.ADMIN, models.UserRole.RECEPTIONIST)),
):
    vendor = db.query(models.Vendor).filter(models.Vendor.id == payload.vendor_id).first()
    if not vendor:
        raise HTTPException(status_code=404, detail="Vendor not found")

    po = models.PurchaseOrder(vendor_id=payload.vendor_id, notes=payload.notes, status=models.PurchaseOrderStatus.ORDERED)
    for item in payload.items:
        po.items.append(models.PurchaseOrderItem(**item.model_dump()))
    db.add(po)
    db.commit()
    db.refresh(po)
    return po


@router.get("/purchase-orders", response_model=List[schemas.PurchaseOrderOut])
def list_purchase_orders(db: Session = Depends(get_db), current_user: models.User = Depends(get_current_user)):
    return db.query(models.PurchaseOrder).order_by(models.PurchaseOrder.created_at.desc()).all()


@router.post("/purchase-orders/{po_id}/receive", response_model=schemas.PurchaseOrderOut)
def receive_stock(
    po_id: str,
    payload: schemas.ReceiveStockRequest,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(*STAFF_ROLES)),
):
    po = db.query(models.PurchaseOrder).filter(models.PurchaseOrder.id == po_id).first()
    if not po:
        raise HTTPException(status_code=404, detail="Purchase order not found")

    po_item = next((i for i in po.items if i.id == payload.purchase_order_item_id), None)
    if not po_item:
        raise HTTPException(status_code=404, detail="Purchase order line item not found")

    remaining = po_item.quantity_ordered - po_item.quantity_received
    if payload.quantity_received > remaining:
        raise HTTPException(status_code=400, detail=f"Only {remaining} units remain to be received")

    po_item.quantity_received += payload.quantity_received

    item = db.query(models.InventoryItem).filter(models.InventoryItem.id == po_item.item_id).first()
    if item:
        item.quantity_on_hand += payload.quantity_received
        db.add(models.StockMovement(
            item_id=item.id,
            movement_type=models.StockMovementType.RECEIVE,
            quantity=payload.quantity_received,
            notes=f"Received against PO {po_id}",
            recorded_by=current_user.id,
        ))

    all_received = all(i.quantity_received >= i.quantity_ordered for i in po.items)
    any_received = any(i.quantity_received > 0 for i in po.items)
    po.status = (
        models.PurchaseOrderStatus.RECEIVED if all_received
        else models.PurchaseOrderStatus.PARTIALLY_RECEIVED if any_received
        else po.status
    )

    db.commit()
    db.refresh(po)
    return po
