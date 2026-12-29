const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_PATTERN = /^\+?[0-9]{7,15}$/;

// Visitors may separate digits with spaces, dots, dashes or brackets.
export function isValidPhone(value) {
  return PHONE_PATTERN.test(value.replace(/[\s().-]/g, ''));
}

export function isValidEmail(value) {
  return EMAIL_PATTERN.test(value.trim());
}
