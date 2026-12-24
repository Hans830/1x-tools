/** Only return canonical, opaque RGB colours, including for shared results. */
export function highlightColor(value: string): string {
  const color = value.trim();
  if (/^#[0-9a-f]{6}$/i.test(color)) return color.toLowerCase();
  if (/^#[0-9a-f]{3}$/i.test(color)) return '#' + [...color.slice(1)].map(c => c+c).join('').toLowerCase();
  const match = /^rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)$/i.exec(color);
  if (match && match.slice(1).every(n => Number(n) <= 255))
    return '#' + match.slice(1).map(n => Number(n).toString(16).padStart(2, '0')).join('');
  throw new Error('Use a hex color like "#ff8800" or "rgb(255, 136, 0)" with channels from 0 to 255.');
}
