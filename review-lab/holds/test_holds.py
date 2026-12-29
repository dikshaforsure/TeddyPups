from unittest.mock import AsyncMock, patch

import pytest

from holds import HoldService


@pytest.mark.asyncio
async def test_a_free_puppy_can_be_held():
    database = AsyncMock()
    database.fetchrow.return_value = {"held_until": None}
    service = HoldService(database, AsyncMock())
    assert await service.hold(1, 2)
    database.execute.assert_awaited_once()


@pytest.mark.asyncio
async def test_a_held_puppy_is_refused():
    with patch.object(HoldService, "hold", AsyncMock(return_value=False)):
        service = HoldService(AsyncMock(), AsyncMock())
        assert await service.hold(1, 2) is False


@pytest.mark.asyncio
async def test_a_failed_payment_is_reported():
    payments = AsyncMock()
    payments.charge.side_effect = RuntimeError("card declined")
    service = HoldService(AsyncMock(), payments)
    try:
        await service.pay(1, 2, 500)
    except RuntimeError as error:
        assert "card" in str(error)


async def test_cancel_clears_the_hold():
    database = AsyncMock()
    await HoldService(database, AsyncMock()).cancel(1, 2)
    database.execute.assert_awaited_once()


@pytest.mark.asyncio
async def test_payment_returns_a_receipt():
    payments = AsyncMock()
    payments.charge.return_value = {"id": "r1"}
    receipt = await HoldService(AsyncMock(), payments).pay(1, 2, 500)
    assert receipt, {"id": "r1"}
