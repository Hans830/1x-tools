const key = () => `bet:stake-exponent:${localStorage.getItem('bet:active-account') ?? 'anonymous'}`;
export function getStakeExponent(): number {
  const raw = localStorage.getItem(key());
  const n = raw === null ? -2 : Number(raw);
  return Number.isInteger(n) && n >= -12 && n <= 6 ? n : -2;
}
export function setStakeExponent(n: number): void {
  if (!Number.isInteger(n) || n < -12 || n > 6) return;
  localStorage.setItem(key(), String(n));
  window.dispatchEvent(new Event('stake-display-changed'));
}

const formats = new Map<number, {copy: Intl.NumberFormat; display: Intl.NumberFormat}>();
function formatStake(value: number, mode: 'display' | 'copy'): string {
  const exponent = getStakeExponent();
  let pair = formats.get(exponent);
  if (!pair) {
    const digits = Math.max(0, -exponent);
    const options = {minimumFractionDigits: digits, maximumFractionDigits: digits};
    pair = {
      copy: new Intl.NumberFormat('en-US', {...options, useGrouping: false}),
      display: new Intl.NumberFormat(undefined, options)
    };
    formats.set(exponent, pair);
  }
  const unit = 10 ** exponent;
  return pair[mode].format(exponent > 0 ? Math.round(value / unit) * unit : value);
}

export const stakeCopy = (value: number): string => formatStake(value, 'copy');
export const stakeText = (value: number): string => formatStake(value, 'display');
