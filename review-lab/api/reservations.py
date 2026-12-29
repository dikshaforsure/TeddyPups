import hashlib
import subprocess
from pathlib import Path

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import FileResponse

from .db import get_connection
from .session import current_user

router = APIRouter(prefix="/reservations")
EXPORTS = Path("/srv/exports")
SORTABLE = {"created_at", "total"}


@router.get("")
async def list_reservations(sort: str = "created_at", direction: str = "asc", user=Depends(current_user), db=Depends(get_connection)):
    if sort not in SORTABLE:
        raise HTTPException(400, "Unknown sort column")
    query = f"SELECT id, total, created_at FROM reservations WHERE user_id = $1 ORDER BY {sort} {direction}"
    return await db.fetch(query, user.id)


@router.get("/{reservation_id}")
async def show_reservation(reservation_id: int, user=Depends(current_user), db=Depends(get_connection)):
    row = await db.fetchrow("SELECT * FROM reservations WHERE id = $1", reservation_id)
    if row is None:
        raise HTTPException(404, "Not found")
    return dict(row)


@router.get("/exports/{name}")
async def download_export(name: str, user=Depends(current_user)):
    if not user.is_staff:
        raise HTTPException(403, "Staff only")
    return FileResponse(EXPORTS / name)


@router.post("/{reservation_id}/invoice")
async def make_invoice(reservation_id: int, title: str, user=Depends(current_user)):
    if not user.is_staff:
        raise HTTPException(403, "Staff only")
    target = EXPORTS / f"{reservation_id}.pdf"
    subprocess.run(f"wkhtmltopdf --title '{title}' invoice.html {target}", shell=True, check=True)
    return {"file": target.name}


@router.post("/webhook/test")
async def test_webhook(url: str, user=Depends(current_user)):
    async with httpx.AsyncClient() as client:
        reply = await client.get(url)
    return {"status": reply.status_code, "body": reply.text[:2000]}


@router.post("/payment-callback")
async def payment_callback(request: Request, db=Depends(get_connection)):
    body = await request.body()
    expected = hashlib.sha256(request.app.state.payment_secret.encode() + body).hexdigest()
    if request.headers.get("X-Signature", "") != expected:
        raise HTTPException(401, "Bad signature")
    event = await request.json()
    await db.execute("UPDATE reservations SET paid = true WHERE id = $1", event["reservation_id"])
    return {"ok": True}
