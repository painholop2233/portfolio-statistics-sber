import type { CurrencyCode } from '../types/portfolio';

export function getCurrencySymbol(currency: CurrencyCode): string {
  switch (currency) {
    case 'RUB':
      return '₽';
    case 'USD':
      return '$';
    case 'EUR':
      return '€';
    case 'CNY':
      return '¥';
    case 'HKD':
      return 'HK$';
    default:
      return currency;
  }
}

export function formatMoney(
  value: number,
  currency: CurrencyCode = 'RUB',
  options?: { signed?: boolean; compact?: boolean; decimals?: number }
): string {
  const { signed = false, compact = false, decimals } = options ?? {};
  const sym = getCurrencySymbol(currency);
  const abs = Math.abs(value);

  const prefix = value < 0 ? '−' : signed && value > 0 ? '+' : '';

  if (compact && abs >= 1_000_000) {
    return `${prefix}${(abs / 1_000_000).toFixed(2).replace('.', ',')} млн ${sym}`;
  }
  if (compact && abs >= 10_000) {
    return `${prefix}${(abs / 1_000).toFixed(1).replace('.', ',')} тыс. ${sym}`;
  }

  const fracDigits = decimals ?? (abs > 0 && abs < 10 ? 2 : abs >= 1000 ? 0 : 2);
  const formatted = new Intl.NumberFormat('ru-RU', {
    minimumFractionDigits: fracDigits,
    maximumFractionDigits: fracDigits,
  }).format(abs);

  return `${prefix}${formatted} ${sym}`;
}

export function formatPercent(value: number, signed = true): string {
  const abs = Math.abs(value);
  const prefix = value < 0 ? '−' : signed && value > 0 ? '+' : '';
  return `${prefix}${abs.toFixed(2).replace('.', ',')}%`;
}

export function formatQty(value: number): string {
  const isInt = Math.abs(value - Math.round(value)) < 1e-6;
  return new Intl.NumberFormat('ru-RU', {
    minimumFractionDigits: isInt ? 0 : 2,
    maximumFractionDigits: isInt ? 0 : 4,
  }).format(value);
}

export function formatDateRu(isoDate: string): string {
  if (!isoDate) return '—';
  const parts = isoDate.slice(0, 10).split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}.${parts[1]}.${parts[0]}`;
}

export function formatMonthRu(ym: string): string {
  if (!ym) return '—';
  const parts = ym.split('-');
  if (parts.length === 3) {
    return `${parts[2]}.${parts[1]}`;
  }
  const [year, month] = parts;
  const months = ['Янв', 'Фев', 'Мар', 'Апр', 'Май', 'Июн', 'Июл', 'Авг', 'Сен', 'Окт', 'Ноя', 'Дек'];
  const idx = parseInt(month, 10) - 1;
  const label = months[idx] ?? month;
  return `${label} ${(year ?? '').slice(2)}`;
}
