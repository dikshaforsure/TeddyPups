# Reservation client

```js
import { createClient } from './client.js';

const client = createClient('https://api.example.com', { timeout: 10 });
const reservations = await client.list();
await client.remove(42);
```

`timeout` is in seconds and defaults to 5. A request is tried three times in total. Errors with status 500 or above are retried.
