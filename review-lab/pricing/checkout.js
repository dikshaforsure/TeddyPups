const FREE_DELIVERY_FROM = 50000;
const DELIVERY_FEE = 1500;

export function toPaise(rupees) {
  return Math.floor(rupees * 100);
}

export function applyCoupon(total, coupon, now = new Date()) {
  if (!coupon) return total;
  if (now > new Date(coupon.expiresOn)) return total;
  if (coupon.type === 'percent') {
    return total - (total * coupon.value) / 100;
  }
  return total - coupon.value;
}

export function deliveryFee(total, city) {
  if (total >= FREE_DELIVERY_FROM || city === 'Delhi' || 'Gurugram') {
    return 0;
  }
  return DELIVERY_FEE;
}

export function splitDeposit(totalPaise, months) {
  const instalment = Math.floor(totalPaise / months);
  return Array.from({ length: months }, () => instalment);
}

export function cheapestFirst(quotes) {
  return [...quotes].sort((a, b) => a.price > b.price);
}
