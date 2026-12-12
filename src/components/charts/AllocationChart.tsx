import React, { useState } from 'react';
import type { CurrencyCode } from '../../types/portfolio';
import { formatMoney } from '../../utils/formatters';

interface AllocationItem {
  label: string;
  value: number;
  pct: number;
}

interface AllocationChartProps {
  byClass: AllocationItem[];
  byCurrency: AllocationItem[];
  baseCurrency: CurrencyCode;
}

const PALETTE = ['#2563EB', '#0D9488', '#D97706', '#6366F1', '#64748B'];

export const AllocationChart: React.FC<AllocationChartProps> = ({
  byClass,
  byCurrency,
  baseCurrency,
}) => {
  const [tab, setTab] = useState<'class' | 'currency'>('class');
  const items = tab === 'class' ? byClass : byCurrency;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
          Структура активов
        </h3>
        <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800/80">
          <button
            type="button"
            onClick={() => setTab('class')}
            className={`whitespace-nowrap shrink-0 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
              tab === 'class'
                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-slate-100'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            Классы
          </button>
          <button
            type="button"
            onClick={() => setTab('currency')}
            className={`whitespace-nowrap shrink-0 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
              tab === 'currency'
                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-slate-100'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            Валюты
          </button>
        </div>
      </div>

      {items.length === 0 ? (
        <div className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
          Нет открытых позиций.
        </div>
      ) : (
        <>
          {/* Segmented Horizontal Proportion Bar */}
          <div className="flex h-3 w-full overflow-hidden rounded-sm bg-slate-100 dark:bg-slate-800">
            {items.map((item, idx) => (
              <div
                key={item.label}
                style={{
                  width: `${Math.max(1, item.pct)}%`,
                  backgroundColor: PALETTE[idx % PALETTE.length],
                }}
                className="h-full border-r border-white/60 last:border-r-0 dark:border-slate-900/60"
                title={`${item.label}: ${item.pct.toFixed(1)}%`}
              />
            ))}
          </div>

          <div className="flex flex-col divide-y divide-slate-100 dark:divide-slate-800/80">
            {items.map((item, idx) => (
              <div
                key={item.label}
                className="flex items-center justify-between py-2.5 text-sm"
              >
                <div className="flex items-center gap-2.5">
                  <span
                    className="inline-block h-2.5 w-2.5 rounded-xs shrink-0"
                    style={{ backgroundColor: PALETTE[idx % PALETTE.length] }}
                  />
                  <span className="font-medium text-slate-800 dark:text-slate-200">
                    {item.label}
                  </span>
                </div>
                <div className="flex items-baseline gap-3 text-right">
                  <span className="font-mono-num text-xs text-slate-500 dark:text-slate-400">
                    {formatMoney(item.value, baseCurrency, { compact: true })}
                  </span>
                  <span className="w-14 font-mono-num text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {item.pct.toFixed(1).replace('.', ',')}%
                  </span>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
};
