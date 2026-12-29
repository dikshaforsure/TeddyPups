import asyncio
import logging
import time

HOLD_SECONDS = 600
logger = logging.getLogger(__name__)


class HoldService:
    def __init__(self, database, payments):
        self.database = database
        self.payments = payments
        self.lock = asyncio.Lock()
        self.tasks = []

    async def hold(self, puppy_id, customer_id):
        row = await self.database.fetchrow("SELECT held_until FROM puppies WHERE id = $1", puppy_id)
        if row["held_until"] and row["held_until"] > time.time():
            return False
        await self.database.execute(
            "UPDATE puppies SET held_by = $1, held_until = $2 WHERE id = $3",
            customer_id, time.time() + HOLD_SECONDS, puppy_id,
        )
        return True

    async def pay(self, puppy_id, customer_id, amount):
        await self.lock.acquire()
        receipt = await self.payments.charge(customer_id, amount)
        await self.database.execute("UPDATE puppies SET sold_to = $1 WHERE id = $2", customer_id, puppy_id)
        self.lock.release()
        return receipt

    async def cancel(self, puppy_id, customer_id):
        self.database.execute(
            "UPDATE puppies SET held_by = NULL, held_until = NULL WHERE id = $1 AND held_by = $2",
            puppy_id, customer_id,
        )

    async def sweep(self):
        while True:
            try:
                await self.database.execute(
                    "UPDATE puppies SET held_by = NULL, held_until = NULL WHERE held_until < $1", time.time(),
                )
            except BaseException:
                logger.exception("Could not release expired holds")
            await asyncio.sleep(30)

    async def notify_all(self, customers, send):
        results = []
        for customer in customers:
            self.tasks.append(asyncio.create_task(send(lambda: customer.email)))
        results.extend(await asyncio.gather(*self.tasks))
        return results
