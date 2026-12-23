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
export function stakeCopy(value: number): string {
  const n = getStakeExponent();
  return new Intl.NumberFormat('en-US', {useGrouping:false, minimumFractionDigits:Math.max(0,-n), maximumFractionDigits:Math.max(0,-n)}).format(n > 0 ? Math.round(value / 10 ** n) * 10 ** n : value);
}
export function stakeText(value: number): string {
  const n = getStakeExponent();
  return Number(stakeCopy(value)).toLocaleString(undefined, {minimumFractionDigits:Math.max(0,-n), maximumFractionDigits:Math.max(0,-n)});
}
