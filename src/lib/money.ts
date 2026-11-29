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
  const sum = leftUnits + rightUnits;
  if (scale === 0) return sum.toString();

  const sign = sum < 0n ? '-' : '';
  const digits = (sum < 0n ? -sum : sum).toString().padStart(scale + 1, '0');
  const whole = digits.slice(0, -scale);
  const fraction = digits.slice(-scale).replace(/0+$/, '');
  return fraction ? `${sign}${whole}.${fraction}` : `${sign}${whole}`;
}
