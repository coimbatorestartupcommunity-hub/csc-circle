

export function minorUnitsToIndianRupeesWords(paise: number): string {
  const num = Math.floor(Math.max(0, paise) / 100);
  const decimalPart = Math.max(0, paise) % 100;
  if (num === 0 && decimalPart === 0) return 'Rupees Zero Only';

  const units = [
    '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
    'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen',
  ];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

  const twoDigits = (n: number): string => {
    if (n < 20) return units[n];
    const u = n % 10;
    return tens[Math.floor(n / 10)] + (u > 0 ? `-${units[u]}` : '');
  };

  const threeDigits = (n: number): string => {
    if (n === 0) return '';
    const hundreds = Math.floor(n / 100);
    const rem = n % 100;
    const parts: string[] = [];
    if (hundreds > 0) parts.push(`${units[hundreds]} Hundred`);
    if (rem > 0) parts.push(twoDigits(rem));
    return parts.join(' ');
  };

  let remaining = num;
  const segments: string[] = [];

  const crores = Math.floor(remaining / 10000000);
  if (crores > 0) {
    segments.push(`${threeDigits(crores)} Crore`);
    remaining %= 10000000;
  }
  const lakhs = Math.floor(remaining / 100000);
  if (lakhs > 0) {
    segments.push(`${twoDigits(lakhs)} Lakh`);
    remaining %= 100000;
  }
  const thousands = Math.floor(remaining / 1000);
  if (thousands > 0) {
    segments.push(`${twoDigits(thousands)} Thousand`);
    remaining %= 1000;
  }
  if (remaining > 0) {
    segments.push(threeDigits(remaining));
  }

  let output = `Rupees ${segments.join(' ').trim() || 'Zero'}`;
  if (decimalPart > 0) {
    output += ` and ${twoDigits(decimalPart)} Paise`;
  }
  return `${output} Only`;
}
