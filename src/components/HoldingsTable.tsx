import React, { useMemo, useState } from 'react';
import { Search, ArrowUpDown, Pencil, Check } from 'lucide-react';
import type { CurrencyCode, InstrumentMetrics } from '../types/portfolio';
import { formatMoney, formatPercent, formatQty } from '../utils/formatters';

interface HoldingsTableProps {
  instruments: InstrumentMetrics[];
  baseCurrency: CurrencyCode;
  selectedTicker: string | null;
  onSelectTicker: (ticker: string) => void;
  onUpdatePrice: (ticker: string, newPrice: number) => void;
  hasFutures?: boolean;
  groupFuturesByBase?: boolean;
  onToggleGroupFutures?: () => void;
  totalMarketValue?: number;
  cashBalance?: number;
  totalAccountValue?: number;
  hasCashTracking?: boolean;
}

type SortKey = 'marketValueBase' | 'returnPct' | 'totalReturnBase' | 'weightPct' | 'ticker';

export const HoldingsTable: React.FC<HoldingsTableProps> = ({
  instruments,
  baseCurrency,
  selectedTicker,
  onSelectTicker,
  onUpdatePrice,
  hasFutures,
  groupFuturesByBase,
  onToggleGroupFutures,
  totalMarketValue,
  cashBalance,
  totalAccountValue,
  hasCashTracking,
}) => {
  const [search, setSearch] = useState('');
  const [classFilter, setClassFilter] = useState<string>('ALL');
  const [showClosed, setShowClosed] = useState(false);
  const [sortKey, setSortKey] = useState<SortKey>('marketValueBase');
  const [sortAsc, setSortAsc] = useState(false);

  const [editingTicker, setEditingTicker] = useState<string | null>(null);
  const [editValue, setEditValue] = useState('');

  const assetClasses = useMemo(() => {
    const set = new Set<string>();
    for (const i of instruments) set.add(i.assetClass);
    return ['ALL', ...Array.from(set)];
  }, [instruments]);

  const closedCount = useMemo(
    () => instruments.filter((i) => Math.abs(i.quantity) <= 1e-6).length,
    [instruments]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return instruments
      .filter((i) => (showClosed ? true : Math.abs(i.quantity) > 1e-6))
      .filter((i) => (classFilter === 'ALL' ? true : i.assetClass === classFilter))
      .filter((i) =>
        q ? i.ticker.toLowerCase().includes(q) || i.name.toLowerCase().includes(q) : true
      )
      .sort((a, b) => {
        let cmp = 0;
        if (sortKey === 'ticker') cmp = a.ticker.localeCompare(b.ticker);
        else cmp = a[sortKey] - b[sortKey];
        return sortAsc ? cmp : -cmp;
      });
  }, [instruments, showClosed, classFilter, search, sortKey, sortAsc]);

  const handleSort = (key: SortKey) => {
    if (sortKey === key) setSortAsc(!sortAsc);
    else {
      setSortKey(key);
      setSortAsc(false);
    }
  };

  const commitPriceEdit = (ticker: string) => {
    const num = parseFloat(editValue.replace(',', '.'));
    if (Number.isFinite(num) && num > 0) {
      onUpdatePrice(ticker, num);
    }
    setEditingTicker(null);
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4">
        <div>
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Позиции и оценка активов
          </h3>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Нажмите на текущую цену для её обновления или кликните по строке для детального графика инструмента
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Поиск тикера..."
              className="w-44 rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-3 text-xs text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>

          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800/80">
            {assetClasses.map((cls) => (
              <button
                key={cls}
                type="button"
                onClick={() => setClassFilter(cls)}
                className={`whitespace-nowrap shrink-0 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  classFilter === cls
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-slate-100'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                {cls === 'ALL' ? 'Все' : cls}
              </button>
            ))}
          </div>

          {hasFutures && onToggleGroupFutures && (
            <label
              title="Объединять фьючерсные контракты по базовому тикеру без даты экспирации (например, NG-9.26 + NG-10.26 → NG)"
              className="flex cursor-pointer items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400"
            >
              <input
                type="checkbox"
                checked={Boolean(groupFuturesByBase)}
                onChange={onToggleGroupFutures}
                className="rounded border-slate-300 text-blue-600"
              />
              <span>Группировать без даты</span>
            </label>
          )}

          <label className="flex cursor-pointer items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400">
            <input
              type="checkbox"
              checked={showClosed}
              onChange={(e) => setShowClosed(e.target.checked)}
              className="rounded border-slate-300 text-blue-600"
            />
            <span>Закрытые{closedCount > 0 ? ` (${closedCount})` : ''}</span>
          </label>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-y border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
              <th className="py-2.5 pr-3 font-medium">
                <button
                  type="button"
                  onClick={() => handleSort('ticker')}
                  className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-200"
                >
                  Инструмент
                  <ArrowUpDown className="h-3 w-3" />
                </button>
              </th>
              <th className="py-2.5 px-3 text-right font-medium">Кол-во</th>
              <th className="py-2.5 px-3 text-right font-medium">Средняя (FIFO)</th>
              <th className="py-2.5 px-3 text-right font-medium">Тек. цена</th>
              <th className="py-2.5 px-3 text-right font-medium">
                <button
                  type="button"
                  onClick={() => handleSort('marketValueBase')}
                  className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-200"
                >
                  Стоимость ({baseCurrency})
                  <ArrowUpDown className="h-3 w-3" />
                </button>
              </th>
              <th className="py-2.5 px-3 text-right font-medium">
                <button
                  type="button"
                  onClick={() => handleSort('weightPct')}
                  className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-200"
                >
                  Доля
                  <ArrowUpDown className="h-3 w-3" />
                </button>
              </th>
              <th className="py-2.5 px-3 text-right font-medium">Дивиденды / Купоны</th>
              <th className="py-2.5 pl-3 text-right font-medium">
                <button
                  type="button"
                  onClick={() => handleSort('returnPct')}
                  className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-200"
                >
                  Итого доходность
                  <ArrowUpDown className="h-3 w-3" />
                </button>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={8} className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
                  Позиции по заданному фильтру не найдены.
                </td>
              </tr>
            ) : (
              filtered.map((inst) => {
                const isSelected = selectedTicker === inst.ticker;
                const isEditing = editingTicker === inst.ticker;
                const isPos = inst.totalReturnBase >= 0;

                return (
                  <tr
                    key={inst.ticker}
                    onClick={() => onSelectTicker(inst.ticker)}
                    className={`cursor-pointer transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/50 ${
                      isSelected ? 'bg-blue-50/60 dark:bg-blue-950/30' : ''
                    }`}
                  >
                    <td className="py-3 pr-3">
                      <div className="font-mono-num text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {inst.ticker}
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                        <span className="truncate max-w-[180px]">
                          {inst.sourceTickers && inst.sourceTickers.length > 1
                            ? inst.sourceTickers.join(', ')
                            : inst.name}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{inst.assetClass}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono-num">{inst.currency}</span>
                      </div>
                    </td>
                    <td className="py-3 px-3 text-right font-mono-num text-slate-800 dark:text-slate-200">
                      <span>{formatQty(inst.quantity)}</span>
                      {inst.quantity < -1e-6 && (
                        <span className="ml-1 text-[10px] font-medium text-amber-600 dark:text-amber-400">
                          шорт
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-3 text-right font-mono-num text-slate-600 dark:text-slate-400">
                      {Math.abs(inst.quantity) > 1e-6
                        ? formatMoney(inst.avgBuyPrice, inst.currency)
                        : 'Закрыта'}
                    </td>
                    <td
                      className="py-3 px-3 text-right font-mono-num"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {inst.priceTargetTicker === null ? (
                        <span className="text-slate-600 dark:text-slate-400">
                          {formatMoney(inst.currentPrice, inst.currency)}
                        </span>
                      ) : isEditing ? (
                        <div className="inline-flex items-center gap-1">
                          <input
                            type="text"
                            autoFocus
                            value={editValue}
                            onChange={(e) => setEditValue(e.target.value)}
                            onKeyDown={(e) => {
                              const target = inst.priceTargetTicker ?? inst.ticker;
                              if (e.key === 'Enter') commitPriceEdit(target);
                              if (e.key === 'Escape') setEditingTicker(null);
                            }}
                            onBlur={() => commitPriceEdit(inst.priceTargetTicker ?? inst.ticker)}
                            className="w-20 rounded border border-blue-500 bg-white px-1.5 py-0.5 text-right text-xs text-slate-900 outline-none dark:bg-slate-800 dark:text-slate-100"
                          />
                          <button
                            type="button"
                            onClick={() => commitPriceEdit(inst.priceTargetTicker ?? inst.ticker)}
                            className="text-emerald-600 hover:text-emerald-700"
                          >
                            <Check className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingTicker(inst.ticker);
                            setEditValue(String(inst.currentPrice));
                          }}
                          title="Изменить текущую рыночную цену"
                          className="group/edit inline-flex items-center gap-1.5 rounded px-1.5 py-0.5 text-slate-900 hover:bg-slate-100 dark:text-slate-100 dark:hover:bg-slate-800"
                        >
                          <span>{formatMoney(inst.currentPrice, inst.currency)}</span>
                          <Pencil className="h-3 w-3 text-slate-400 opacity-0 transition-opacity group-hover/edit:opacity-100" />
                        </button>
                      )}
                    </td>
                    <td className="py-3 px-3 text-right font-mono-num font-medium text-slate-900 dark:text-slate-100">
                      {inst.assetClass === 'Фьючерсы' ? (
                        <span className="text-xs font-normal text-slate-500 dark:text-slate-400">
                          Срочный
                        </span>
                      ) : (
                        formatMoney(inst.marketValueBase, baseCurrency)
                      )}
                    </td>
                    <td className="py-3 px-3 text-right font-mono-num text-slate-600 dark:text-slate-400">
                      {inst.assetClass === 'Фьючерсы'
                        ? '—'
                        : `${inst.weightPct.toFixed(1).replace('.', ',')}%`}
                    </td>
                    <td className="py-3 px-3 text-right font-mono-num text-blue-700 dark:text-blue-400">
                      {inst.dividendsBase > 0
                        ? formatMoney(inst.dividendsBase, baseCurrency, { signed: true })
                        : '—'}
                    </td>
                    <td className="py-3 pl-3 text-right">
                      <div
                        className={`font-mono-num font-semibold ${
                          isPos
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {formatMoney(inst.totalReturnBase, baseCurrency, { signed: true })}
                      </div>
                      <div
                        className={`font-mono-num text-[11px] ${
                          isPos
                            ? 'text-emerald-700/80 dark:text-emerald-400/80'
                            : 'text-red-600/80 dark:text-red-400/80'
                        }`}
                      >
                        {formatPercent(inst.returnPct)}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {hasCashTracking &&
        totalMarketValue !== undefined &&
        cashBalance !== undefined &&
        totalAccountValue !== undefined && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-4 border-t border-slate-200 pt-4 text-xs dark:border-slate-800">
            <div className="flex flex-wrap items-center gap-6">
              <div>
                <span className="text-slate-500 dark:text-slate-400">Ценные бумаги: </span>
                <span className="font-mono-num font-semibold text-slate-900 dark:text-slate-100">
                  {formatMoney(totalMarketValue, baseCurrency)}
                </span>
              </div>
              <div>
                <span className="text-slate-500 dark:text-slate-400">Денежные средства: </span>
                <span className="font-mono-num font-semibold text-slate-900 dark:text-slate-100">
                  {formatMoney(cashBalance, baseCurrency)}
                </span>
              </div>
            </div>
            <div>
              <span className="text-slate-500 dark:text-slate-400">Итого средства на счёте: </span>
              <span className="font-mono-num text-sm font-bold text-slate-900 dark:text-slate-100">
                {formatMoney(totalAccountValue, baseCurrency)}
              </span>
            </div>
          </div>
        )}
    </div>
  );
};
