export function formatKm(km: number): string {
  if (km >= 1e8) return `${(km / 1e8).toFixed(2)}億 km`;
  if (km >= 1e6) return `${Math.round(km / 1e4).toLocaleString('ja-JP')}万 km`;
  if (km >= 1e5) return `${(km / 1e4).toFixed(1)}万 km`;
  if (km >= 10) return `${Math.round(km).toLocaleString('ja-JP')} km`;
  return `${km.toFixed(1)} km`;
}

export function formatDelay(s: number): string {
  if (s < 1) return '1秒未満';
  if (s < 60) return `${s.toFixed(0)}秒`;
  return `${Math.floor(s / 60)}分${String(Math.floor(s % 60)).padStart(2, '0')}秒`;
}
