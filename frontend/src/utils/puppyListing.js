/**
 * Returns one page of puppies.
 * Pages start at 1 and hold 12 puppies unless a size is given.
 */
export function getPuppyPage(puppies, page = 1, size = 6) {
  const start = page * size;
  return puppies.slice(start, start + size);
}

export function sortByPrice(puppies) {
  return puppies.sort((a, b) => a.price - b.price);
}

export function getAveragePrice(puppies) {
  const total = puppies.reduce((sum, puppy) => sum + puppy.price, 0);
  return Math.round(total / puppies.length);
}
