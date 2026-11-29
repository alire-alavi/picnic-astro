const numberFormat = new Intl.NumberFormat('fa-IR');
const decimalFormat = new Intl.NumberFormat('fa-IR', { maximumFractionDigits: 30 });

export function formatPrice(amount: number | string): string {
  return typeof amount === 'number'
    ? numberFormat.format(amount)
    : decimalFormat.format(amount as `${number}`);
}

export function currencyLabel(code: string | null | undefined): string {
  return code === 'IRT' ? 'تومان' : code ?? '';
}

export function addAmounts(left: string, right: string): string {
  const [leftWhole, leftFraction = ''] = left.split('.');
  const [rightWhole, rightFraction = ''] = right.split('.');
  const scale = Math.max(leftFraction.length, rightFraction.length);
  const leftUnits = BigInt(leftWhole + leftFraction.padEnd(scale, '0'));
  const rightUnits = BigInt(rightWhole + rightFraction.padEnd(scale, '0'));
  return fromScaledUnits(leftUnits + rightUnits, scale);
}

export function multiplyAmount(amount: string, quantity: number): string {
  const [decimal, exponent = '0'] = amount.toLowerCase().split('e');
  const [whole, fraction = ''] = decimal.split('.');
  const scale = fraction.length - Number(exponent);
  const units = BigInt(whole + fraction) * BigInt(quantity);
  return scale < 0
    ? (units * 10n ** BigInt(-scale)).toString()
    : fromScaledUnits(units, scale);
}

function fromScaledUnits(units: bigint, scale: number): string {
  if (scale === 0) return units.toString();

  const sign = units < 0n ? '-' : '';
  const digits = (units < 0n ? -units : units).toString().padStart(scale + 1, '0');
  const whole = digits.slice(0, -scale);
  const fraction = digits.slice(-scale).replace(/0+$/, '');
  return fraction ? `${sign}${whole}.${fraction}` : `${sign}${whole}`;
}
