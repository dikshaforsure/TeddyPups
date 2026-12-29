/**
 * Creates a reservation client.
 * @param {string} baseUrl API address without a trailing slash.
 * @param {{ timeout?: number, retries?: number }} [options] timeout in milliseconds.
 */
export function createClient(baseUrl, { timeout = 5000, retries = 2 } = {}) {
  async function request(path, init = {}) {
    let lastError;
    for (let attempt = 0; attempt <= retries; attempt += 1) {
      try {
        const response = await fetch(baseUrl + path, { ...init, signal: AbortSignal.timeout(timeout) });
        if (response.status < 500) return response;
        lastError = new Error(`Server replied ${response.status}`);
      } catch (error) {
        lastError = error;
      }
    }
    throw lastError;
  }

  return {
    list: () => request('/reservations'),
    cancel: (id) => request(`/reservations/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  };
}
