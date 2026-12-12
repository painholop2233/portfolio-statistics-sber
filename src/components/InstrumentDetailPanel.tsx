import React, { useState } from 'react';
import { X } from 'lucide-react';
import type {
  CurrencyCode,
  InstrumentMetrics,
  ParsedTransaction,
} from '../types/portfolio';
import {
  formatDateRu,
  formatMoney,
  formatMonthRu,
  formatPercent,
  formatQty,
} from '../utils/formatters';

interface InstrumentDetailPanelProps {
  instrument: InstrumentMetrics;
  transactions: ParsedTransaction[];
  baseCurrency: CurrencyCode;
  onClose: () => void;
  onUpdatePrice: (ticker: string, price: number) => void;
}

export const InstrumentDetailPanel: React.FC<InstrumentDetailPanelProps> = ({
  instrument,
  transactions,
  baseCurrency,
  onClose,
  onUpdatePrice,
}) => {
  const [priceDraft, setPriceDraft] = useState(String(instrument.currentPrice));

  const sourceSet = new Set(instrument.sourceTickers ?? [instrument.ticker]);
  const isGroupedMulti = (instrument.sourceTickers?.length ?? 0) > 1;

  const instTx = transactions
    .filter((t) => sourceSet.has(t.ticker))
    .sort((a, b) => b.date.localeCompare(a.date));

  const series = instrument.monthlySeries;
  const width = 420;
  const height = 140;
  const pad = { top: 12, right: 12, bottom: 24, left: 42 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const vals = [0, ...series.map((s) => s.cumulativeReturnPct)];
  let min = Math.min(...vals);
  let max = Math.max(...vals);
  if (min === max) {
    min -= 5;
    max += 5;
  }
  const span = max - min;
  min -= span * 0.1;
  max += span * 0.1;

  const getX = (i: number) =>
    series.length <= 1 ? pad.left + plotW / 2 : pad.left + (i / (series.length - 1)) * plotW;
  const getY = (v: number) => pad.top + plotH - ((v - min) / (max - min)) * plotH;
  const zeroY = getY(0);

  const linePath = series
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${getX(i).toFixed(1)} ${getY(pt.cumulativeReturnPct).toFixed(1)}`)
    .join(' ');

  const isPositive = instrument.totalReturnBase >= 0;
  const stroke = isPositive ? '#16A34A' : '#DC2626';

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/40 backdrop-blur-[1px]">
      <div className="flex h-full w-full max-w-lg flex-col border-l border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-900">
        {/* Header */}
        <div className="flex items-start justify-between border-b border-slate-200 px-6 py-4 dark:border-slate-800">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span>{instrument.assetClass}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-num">{instrument.currency}</span>
              <span aria-hidden="true">·</span>
              <span>Сделок: {instrument.tradeCount}</span>
              {isGroupedMulti && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-num">{instrument.sourceTickers!.join(', ')}</span>
                </>
              )}
            </div>
            <h2 className="mt-1 text-lg font-bold text-slate-900 dark:text-slate-100">
              <span className="font-mono-num">{instrument.ticker}</span> — {instrument.name}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-6 py-5">
          {/* Summary Grid */}
          <div className="grid grid-cols-2 gap-4 border-b border-slate-100 pb-5 dark:border-slate-800">
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">Полный результат</div>
              <div
                className={`mt-1 font-mono-num text-xl font-bold ${
                  isPositive
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-red-600 dark:text-red-400'
                }`}
              >
                {formatMoney(instrument.totalReturnBase, baseCurrency, { signed: true })}
              </div>
              <div
                className={`font-mono-num text-xs font-medium ${
                  isPositive
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-red-600 dark:text-red-400'
                }`}
              >
                {formatPercent(instrument.returnPct)} на вложенный капитал
              </div>
            </div>

            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                {instrument.assetClass === 'Фьючерсы' ? 'Позиция (срочный рынок)' : 'Текущая оценка'}
              </div>
              <div className="mt-1 font-mono-num text-xl font-bold text-slate-900 dark:text-slate-100">
                {instrument.assetClass === 'Фьючерсы'
                  ? `${formatQty(Math.abs(instrument.quantity))} контр.`
                  : formatMoney(instrument.marketValueBase, baseCurrency)}
              </div>
              <div className="font-mono-num text-xs text-slate-500 dark:text-slate-400">
                {instrument.assetClass === 'Фьючерсы'
                  ? instrument.quantity < -1e-6
                    ? 'Короткая позиция (шорт)'
                    : instrument.quantity > 1e-6
                    ? 'Длинная позиция (лонг)'
                    : 'Позиция закрыта'
                  : `${formatQty(instrument.quantity)} шт. · Доля ${instrument.weightPct.toFixed(1)}%`}
              </div>
            </div>
          </div>

          {/* Update Market Price Control */}
          {instrument.priceTargetTicker !== null && (
            <div className="mt-4 flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50/70 px-4 py-3 dark:border-slate-800 dark:bg-slate-950/50">
              <div>
                <div className="text-xs font-medium text-slate-800 dark:text-slate-200">
                  Текущая рыночная цена ({instrument.currency})
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  Средняя покупка FIFO: {formatMoney(instrument.avgBuyPrice, instrument.currency)}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={priceDraft}
                  onChange={(e) => setPriceDraft(e.target.value)}
                  className="w-24 rounded border border-slate-300 bg-white px-2.5 py-1 text-right font-mono-num text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
                <button
                  type="button"
                  onClick={() => {
                    const p = parseFloat(priceDraft.replace(',', '.'));
                    const targetTicker = instrument.priceTargetTicker ?? instrument.ticker;
                    if (Number.isFinite(p) && p > 0) onUpdatePrice(targetTicker, p);
                  }}
                  className="rounded bg-blue-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-blue-700"
                >
                  Обновить
                </button>
              </div>
            </div>
          )}

          {/* Factor Attribution */}
          <div className="mt-5 grid grid-cols-2 gap-y-2.5 border-b border-slate-100 pb-5 text-xs dark:border-slate-800">
            <span className="text-slate-500 dark:text-slate-400">Переоценка позиции</span>
            <span
              className={`text-right font-mono-num font-medium ${
                instrument.unrealizedPnlBase >= 0
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-red-600 dark:text-red-400'
              }`}
            >
              {formatMoney(instrument.unrealizedPnlBase, baseCurrency, { signed: true })}
            </span>
            <span className="text-slate-500 dark:text-slate-400">
              {instrument.assetClass === 'Фьючерсы' ? 'Вариационная маржа' : 'Зафиксировано по продажам'}
            </span>
            <span className="text-right font-mono-num font-medium text-slate-800 dark:text-slate-200">
              {formatMoney(instrument.realizedPnlBase, baseCurrency, { signed: true })}
            </span>
            <span className="text-slate-500 dark:text-slate-400">Дивиденды и купоны</span>
            <span className="text-right font-mono-num font-medium text-blue-700 dark:text-blue-400">
              {formatMoney(instrument.dividendsBase, baseCurrency, { signed: instrument.dividendsBase > 0 })}
            </span>
            <span className="text-slate-500 dark:text-slate-400">Комиссии и налоги</span>
            <span className="text-right font-mono-num text-slate-600 dark:text-slate-400">
              {formatMoney(-(instrument.commissionsBase + instrument.taxesBase), baseCurrency)}
            </span>
          </div>

          {/* Mini Return Curve */}
          {series.length > 0 && (
            <div className="mt-5">
              <div className="mb-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
                {series[0]?.month.length === 10
                  ? 'Динамика доходности по дням (%)'
                  : 'Накопленная доходность по месяцам (%)'}
              </div>
              <svg viewBox={`0 0 ${width} ${height}`} className="h-auto w-full">
                {zeroY >= pad.top && zeroY <= pad.top + plotH && (
                  <line
                    x1={pad.left}
                    x2={width - pad.right}
                    y1={zeroY}
                    y2={zeroY}
                    className="stroke-slate-300 dark:stroke-slate-700"
                    strokeDasharray="3 3"
                  />
                )}
                <text
                  x={pad.left - 6}
                  y={pad.top + 8}
                  textAnchor="end"
                  className="fill-slate-400 text-[10px] font-mono"
                >
                  {max.toFixed(0)}%
                </text>
                <text
                  x={pad.left - 6}
                  y={pad.top + plotH}
                  textAnchor="end"
                  className="fill-slate-400 text-[10px] font-mono"
                >
                  {min.toFixed(0)}%
                </text>
                <path
                  d={linePath}
                  fill="none"
                  stroke={stroke}
                  strokeWidth={2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                {series.map((pt, i) => {
                  if (i !== 0 && i !== series.length - 1 && i !== Math.floor(series.length / 2)) {
                    return null;
                  }
                  return (
                    <text
                      key={pt.month}
                      x={getX(i)}
                      y={height - 6}
                      textAnchor="middle"
                      className="fill-slate-400 text-[10px] font-mono"
                    >
                      {formatMonthRu(pt.month)}
                    </text>
                  );
                })}
              </svg>
            </div>
          )}

          {/* Ticker Transactions */}
          <div className="mt-5">
            <div className="mb-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
              История операций по {instrument.ticker}
            </div>
            <div className="divide-y divide-slate-100 border-t border-slate-100 text-xs dark:divide-slate-800 dark:border-slate-800">
              {instTx.map((tx) => (
                <div key={tx.id} className="flex items-center justify-between py-2.5">
                  <div>
                    <div className="font-medium text-slate-800 dark:text-slate-200">
                      {tx.type === 'buy'
                        ? 'Покупка'
                        : tx.type === 'sell'
                        ? 'Продажа'
                        : tx.type === 'dividend'
                        ? 'Дивиденд'
                        : tx.type === 'coupon'
                        ? 'Купон'
                        : tx.type === 'variation_margin'
                        ? 'Вариационная маржа'
                        : tx.type}
                      {tx.quantity > 0 &&
                        ` · ${formatQty(tx.quantity)} ${
                          instrument.assetClass === 'Фьючерсы' ? 'контр.' : 'шт.'
                        }`}
                    </div>
                    <div className="font-mono-num text-[11px] text-slate-500 dark:text-slate-400">
                      {formatDateRu(tx.date)}
                      {isGroupedMulti && ` · ${tx.ticker}`}
                      {tx.price > 0 && ` · по ${formatMoney(tx.price, tx.currency)}`}
                    </div>
                  </div>
                  <div
                    className={`font-mono-num font-medium ${
                      tx.type === 'variation_margin'
                        ? tx.amount >= 0
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-red-600 dark:text-red-400'
                        : 'text-slate-900 dark:text-slate-100'
                    }`}
                  >
                    {formatMoney(tx.amount, tx.currency, {
                      signed: tx.type === 'variation_margin',
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
