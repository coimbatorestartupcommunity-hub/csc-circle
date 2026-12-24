/**
 * One spelling for a phone number: digits only, with the country code. Ten digits mean an Indian number, so
 * "98765 43210", "098765 43210" and "+91 98765 43210" are the same person. Whole numbers are compared, never just their
 * ending, because a number from another country can end with the same ten digits.
 * The database uses the same rule (private.phone_key).
 */
export function phoneKey(input: string | null | undefined): string {
  const digits = (input ?? "").replace(/\D/g, "").replace(/^0+/, "");
  return digits.length === 10 ? `91${digits}` : digits;
}

export function samePhone(a: string | null | undefined, b: string | null | undefined): boolean {
  const key = phoneKey(a);
  return key.length >= 11 && key === phoneKey(b);
}

/** Codes are sent to Indian mobile numbers only, which is what the forms ask for ("+91" and ten digits). */
export function isIndianMobile(input: string | null | undefined): boolean {
  return /^91[6-9]\d{9}$/.test(phoneKey(input));
}

/** For screens: "+91 98765 43210", or "+" and the digits for other countries. */
export function displayPhone(input: string | null | undefined): string {
  const key = phoneKey(input);
  if (!key) return "";
  return /^91\d{10}$/.test(key) ? `+91 ${key.slice(2, 7)} ${key.slice(7)}` : `+${key}`;
}

/** For the forms that show a fixed "+91" in front: the ten digits of an Indian number, otherwise nothing. */
export function indianMobileDigits(input: string | null | undefined): string {
  const key = phoneKey(input);
  return /^91\d{10}$/.test(key) ? key.slice(2) : "";
}
