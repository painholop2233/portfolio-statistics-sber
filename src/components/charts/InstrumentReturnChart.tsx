import React, { useMemo, useState } from 'react';
import type { CurrencyCode, InstrumentMetrics } from '../../types/portfolio';
import { formatMoney, formatMonthRu, formatPercent } from '../../utils/formatters';

interface InstrumentReturnChartProps {
  instruments: InstrumentMetrics[];
  baseCurrency: CurrencyCode;
  selectedTicker: string | null;
  onSelectTicker: (ticker: string | null) => void;
  hasFutures?: boolean;
  groupFuturesByBase?: boolean;
  onToggleGroupFutures?: () => void;
}

type ViewMode = 'ranking_pct' | 'ranking_abs' | 'curves' | 'breakdown';

const SERIES_COLORS = [
  '#2563EB', // Cobalt
  '#16A34A', // Emerald
  '#D97706', // Amber
  '#7C3AED', // Violet
  '#0891B2', // Cyan
  '#DB2777', // Rose
  '#4F46E5', // Indigo
  '#0D9488', // Teal
];

export const InstrumentReturnChart: React.FC<InstrumentReturnChartProps> = ({
  instruments,
  baseCurrency,
  selectedTicker,
  onSelectTicker,
  hasFutures,
  groupFuturesByBase,
  onToggleGroupFutures,
}) => {
  const [viewMode, setViewMode] = useState<ViewMode>('ranking_pct');
  const [visibleTickers, setVisibleTickers] = useState<string[]>(() =>
    instruments.slice(0, 5).map((i) => i.ticker)
  );
  const [hoverMonthIdx, setHoverMonthIdx] = useState<number | null>(null);

  // Sync visible tickers if report changes
  const activeCurveTickers = useMemo(() => {
    const valid = visibleTickers.filter((t) => instruments.some((i) => i.ticker === t));
    if (valid.length > 0) return valid;
    return instruments.slice(0, 5).map((i) => i.ticker);
  }, [visibleTickers, instruments]);

  const sortedForRanking = useMemo(() => {
    const copy = [...instruments];
    if (viewMode === 'ranking_pct') {
      copy.sort((a, b) => b.returnPct - a.returnPct);
    } else if (viewMode === 'ranking_abs' || viewMode === 'breakdown') {
      copy.sort((a, b) => b.totalReturnBase - a.totalReturnBase);
    }
    return copy;
  }, [instruments, viewMode]);

  const toggleTickerCurve = (ticker: string) => {
    setVisibleTickers((prev) => {
      const current = prev.filter((t) => instruments.some((i) => i.ticker === t));
      const base = current.length > 0 ? current : instruments.slice(0, 5).map((i) => i.ticker);
      if (base.includes(ticker)) {
        if (base.length <= 1) return base;
        return base.filter((t) => t !== ticker);
      }
      return [...base.slice(-7), ticker];
    });
  };

  if (instruments.length === 0) {
    return (
      <div className="flex h-64 items-center justify-center text-sm text-slate-500 dark:text-slate-400">
        Нет инструментов для построения графиков доходности.
      </div>
    );
  }

  // Ranking Diverging Bar Chart Calculations
  const maxAbsVal = Math.max(
    1,
    ...sortedForRanking.map((i) =>
      viewMode === 'ranking_pct' ? Math.abs(i.returnPct) : Math.abs(i.totalReturnBase)
    )
  );

  // Multi-line Monthly Curves Calculations
  const curveInstruments = instruments.filter((i) => activeCurveTickers.includes(i.ticker));
  const months = instruments[0]?.monthlySeries.map((m) => m.month) ?? [];

  const curveGeometry = useMemo(() => {
    const width = 760;
    const height = 280;
    const pad = { top: 18, right: 20, bottom: 32, left: 56 };
    const plotW = width - pad.left - pad.right;
    const plotH = height - pad.top - pad.bottom;

    const allVals: number[] = [0];
    for (const inst of curveInstruments) {
      for (const pt of inst.monthlySeries) {
        allVals.push(pt.cumulativeReturnPct);
      }
    }
    let min = Math.min(...allVals);
    let max = Math.max(...allVals);
    if (min === max) {
      min -= 5;
      max += 5;
    }
    const span = max - min;
    min -= span * 0.1;
    max += span * 0.1;

    const getX = (idx: number) =>
      months.length <= 1 ? pad.left + plotW / 2 : pad.left + (idx / (months.length - 1)) * plotW;
    const getY = (val: number) => pad.top + plotH - ((val - min) / (max - min)) * plotH;

    const ticks: number[] = [];
    for (let i = 0; i <= 4; i++) {
      ticks.push(min + ((max - min) * i) / 4);
    }

    return { width, height, pad, plotW, plotH, min, max, getX, getY, ticks, zeroY: getY(0) };
  }, [curveInstruments, months.length]);

  const activeMonthIdx = hoverMonthIdx !== null ? hoverMonthIdx : Math.max(0, months.length - 1);

  return (
    <div className="flex flex-col gap-5">
      {/* Header & Mode Switch */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Доходность по инструментам
          </h3>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Полный финансовый результат (переоценка + фиксация прибыли + дивиденды и купоны − комиссии и налоги)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {hasFutures && onToggleGroupFutures && (
            <label
              title="Объединять фьючерсные контракты по базовому тикеру без даты экспирации (например, NG-9.26 + NG-10.26 → NG)"
              className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700/70"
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

          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800/80">
          <button
            type="button"
            onClick={() => setViewMode('ranking_pct')}
            className={`whitespace-nowrap shrink-0 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              viewMode === 'ranking_pct'
                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-slate-100'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            Рейтинг (%)
          </button>
          <button
            type="button"
            onClick={() => setViewMode('ranking_abs')}
            className={`whitespace-nowrap shrink-0 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              viewMode === 'ranking_abs'
                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-slate-100'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            Вклад ({baseCurrency})
          </button>
          <button
            type="button"
            onClick={() => setViewMode('curves')}
            className={`whitespace-nowrap shrink-0 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              viewMode === 'curves'
                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-slate-100'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            {months[0]?.length === 10 ? 'Кривые по дням' : 'Кривые по месяцам'}
          </button>
          <button
            type="button"
            onClick={() => setViewMode('breakdown')}
            className={`whitespace-nowrap shrink-0 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              viewMode === 'breakdown'
                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-slate-100'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            Структура дохода
          </button>
        </div>
        </div>
      </div>

      {/* Mode 1 & 2: Diverging Horizontal Bar Chart */}
      {(viewMode === 'ranking_pct' || viewMode === 'ranking_abs') && (
        <div className="flex flex-col divide-y divide-slate-100 dark:divide-slate-800/80">
          {sortedForRanking.map((inst) => {
            const val = viewMode === 'ranking_pct' ? inst.returnPct : inst.totalReturnBase;
            const isPos = val >= 0;
            const barPct = Math.min(100, (Math.abs(val) / maxAbsVal) * 100);
            const isSelected = selectedTicker === inst.ticker;

            return (
              <button
                key={inst.ticker}
                type="button"
                onClick={() => onSelectTicker(isSelected ? null : inst.ticker)}
                className={`group grid w-full grid-cols-12 items-center gap-3 px-2 py-2.5 text-left transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/50 ${
                  isSelected ? 'bg-blue-50/70 dark:bg-blue-950/30' : ''
                }`}
              >
                <div className="col-span-4 sm:col-span-3 flex items-baseline gap-2 overflow-hidden">
                  <span className="font-mono-num text-sm font-semibold text-slate-900 dark:text-slate-100 shrink-0">
                    {inst.ticker}
                  </span>
                  <span className="truncate text-xs text-slate-500 dark:text-slate-400">
                    {inst.sourceTickers && inst.sourceTickers.length > 1
                      ? `${inst.name} · ${inst.sourceTickers.join(', ')}`
                      : inst.name}
                  </span>
                </div>

                {/* Diverging Bar Track */}
                <div className="col-span-5 sm:col-span-6 flex items-center">
                  {/* Negative half */}
                  <div className="flex h-5 w-1/2 justify-end border-r border-slate-300 pr-0.5 dark:border-slate-700">
                    {!isPos && (
                      <div
                        className="h-full rounded-l-sm bg-red-500/85 transition-all duration-200 group-hover:bg-red-600"
                        style={{ width: `${Math.max(2, barPct)}%` }}
                      />
                    )}
                  </div>
                  {/* Positive half */}
                  <div className="flex h-5 w-1/2 justify-start pl-0.5">
                    {isPos && (
                      <div
                        className="h-full rounded-r-sm bg-emerald-600/85 transition-all duration-200 group-hover:bg-emerald-600"
                        style={{ width: `${Math.max(2, barPct)}%` }}
                      />
                    )}
                  </div>
                </div>

                {/* Values */}
                <div className="col-span-3 text-right">
                  <div
                    className={`font-mono-num text-xs sm:text-sm font-semibold ${
                      isPos
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-red-600 dark:text-red-400'
                    }`}
                  >
                    {viewMode === 'ranking_pct'
                      ? formatPercent(inst.returnPct)
                      : formatMoney(inst.totalReturnBase, baseCurrency, { signed: true })}
                  </div>
                  <div className="font-mono-num text-[11px] text-slate-500 dark:text-slate-400">
                    {viewMode === 'ranking_pct'
                      ? formatMoney(inst.totalReturnBase, baseCurrency, { signed: true, compact: true })
                      : formatPercent(inst.returnPct)}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Mode 3: Multi-Line Cumulative Return Curves */}
      {viewMode === 'curves' && (
        <div className="flex flex-col gap-4">
          {/* Interactive Ticker Selector */}
          <div className="flex flex-wrap items-center gap-1.5">
            {instruments.map((inst, idx) => {
              const activeIdx = activeCurveTickers.indexOf(inst.ticker);
              const isActive = activeIdx !== -1;
              const color = isActive ? SERIES_COLORS[activeIdx % SERIES_COLORS.length] : undefined;
              return (
                <button
                  key={inst.ticker}
                  type="button"
                  onClick={() => toggleTickerCurve(inst.ticker)}
                  className={`flex items-center gap-2 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    isActive
                      ? 'border-slate-300 bg-white text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100'
                      : 'border-slate-200 bg-slate-50 text-slate-500 hover:text-slate-800 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400'
                  }`}
                >
                  <span
                    className="inline-block h-2 w-2 rounded-xs"
                    style={{ backgroundColor: color ?? '#94A3B8' }}
                  />
                  <span className="font-mono-num">{inst.ticker}</span>
                  <span
                    className={`font-mono-num ${
                      inst.returnPct >= 0
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-red-600 dark:text-red-400'
                    }`}
                  >
                    {formatPercent(inst.returnPct)}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Active Month Readout */}
          {months[activeMonthIdx] && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-y border-slate-100 py-2 text-xs dark:border-slate-800">
              <span className="font-mono-num font-semibold text-slate-700 dark:text-slate-300">
                {formatMonthRu(months[activeMonthIdx])}
              </span>
              {curveInstruments.map((inst, idx) => {
                const pt = inst.monthlySeries[activeMonthIdx];
                const color = SERIES_COLORS[idx % SERIES_COLORS.length];
                return (
                  <span key={inst.ticker} className="flex items-center gap-1.5 font-mono-num">
                    <span
                      className="inline-block h-2 w-2 rounded-xs"
                      style={{ backgroundColor: color }}
                    />
                    <span className="text-slate-700 dark:text-slate-300">{inst.ticker}:</span>
                    <span
                      className={
                        (pt?.cumulativeReturnPct ?? 0) >= 0
                          ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                          : 'text-red-600 dark:text-red-400 font-medium'
                      }
                    >
                      {formatPercent(pt?.cumulativeReturnPct ?? 0)}
                    </span>
                  </span>
                );
              })}
            </div>
          )}

          {/* SVG Multi-line Chart */}
          <svg
            viewBox={`0 0 ${curveGeometry.width} ${curveGeometry.height}`}
            className="h-auto w-full select-none overflow-visible"
            onMouseLeave={() => setHoverMonthIdx(null)}
          >
            {curveGeometry.ticks.map((t, i) => {
              const y = curveGeometry.getY(t);
              return (
                <g key={i}>
                  <line
                    x1={curveGeometry.pad.left}
                    x2={curveGeometry.width - curveGeometry.pad.right}
                    y1={y}
                    y2={y}
                    className="stroke-slate-200 dark:stroke-slate-800"
                    strokeWidth={1}
                  />
                  <text
                    x={curveGeometry.pad.left - 8}
                    y={y + 4}
                    textAnchor="end"
                    className="fill-slate-500 text-[11px] font-mono dark:fill-slate-400"
                  >
                    {`${t >= 0 ? '+' : '−'}${Math.abs(t).toFixed(0)}%`}
                  </text>
                </g>
              );
            })}

            {curveGeometry.zeroY >= curveGeometry.pad.top &&
              curveGeometry.zeroY <= curveGeometry.pad.top + curveGeometry.plotH && (
                <line
                  x1={curveGeometry.pad.left}
                  x2={curveGeometry.width - curveGeometry.pad.right}
                  y1={curveGeometry.zeroY}
                  y2={curveGeometry.zeroY}
                  className="stroke-slate-400 dark:stroke-slate-600"
                  strokeWidth={1}
                  strokeDasharray="4 4"
                />
              )}

            {curveInstruments.map((inst, idx) => {
              const color = SERIES_COLORS[idx % SERIES_COLORS.length];
              const path = inst.monthlySeries
                .map(
                  (pt, mIdx) =>
                    `${mIdx === 0 ? 'M' : 'L'} ${curveGeometry.getX(mIdx).toFixed(1)} ${curveGeometry
                      .getY(pt.cumulativeReturnPct)
                      .toFixed(1)}`
                )
                .join(' ');
              const activePt = inst.monthlySeries[activeMonthIdx];

              return (
                <g key={inst.ticker}>
                  <path
                    d={path}
                    fill="none"
                    stroke={color}
                    strokeWidth={2.25}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  {activePt && (
                    <circle
                      cx={curveGeometry.getX(activeMonthIdx)}
                      cy={curveGeometry.getY(activePt.cumulativeReturnPct)}
                      r={4}
                      fill={color}
                      className="stroke-white dark:stroke-slate-900"
                      strokeWidth={2}
                    />
                  )}
                </g>
              );
            })}

            {months.map((m, i) => {
              const step = Math.max(1, Math.ceil(months.length / 8));
              if (i % step !== 0 && i !== months.length - 1) return null;
              return (
                <text
                  key={m}
                  x={curveGeometry.getX(i)}
                  y={curveGeometry.height - 8}
                  textAnchor="middle"
                  className="fill-slate-500 text-[11px] font-mono dark:fill-slate-400"
                >
                  {formatMonthRu(m)}
                </text>
              );
            })}

            {/* Hover vertical guide */}
            {months[activeMonthIdx] && (
              <line
                x1={curveGeometry.getX(activeMonthIdx)}
                x2={curveGeometry.getX(activeMonthIdx)}
                y1={curveGeometry.pad.top}
                y2={curveGeometry.pad.top + curveGeometry.plotH}
                className="stroke-slate-300 dark:stroke-slate-700"
                strokeWidth={1}
                strokeDasharray="3 3"
              />
            )}

            {months.map((_, i) => {
              const colW = months.length > 1 ? curveGeometry.plotW / (months.length - 1) : curveGeometry.plotW;
              const x = Math.max(curveGeometry.pad.left, curveGeometry.getX(i) - colW / 2);
              return (
                <rect
                  key={i}
                  x={x}
                  y={curveGeometry.pad.top}
                  width={Math.max(12, colW)}
                  height={curveGeometry.plotH}
                  fill="transparent"
                  onMouseEnter={() => setHoverMonthIdx(i)}
                />
              );
            })}
          </svg>
        </div>
      )}

      {/* Mode 4: Factor Breakdown Table + Visual Bars */}
      {viewMode === 'breakdown' && (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                <th className="py-2 pr-3 font-medium">Инструмент</th>
                <th className="py-2 px-3 text-right font-medium">Переоценка</th>
                <th className="py-2 px-3 text-right font-medium">Зафиксировано</th>
                <th className="py-2 px-3 text-right font-medium">Дивиденды / Купоны</th>
                <th className="py-2 px-3 text-right font-medium">Комиссии и налоги</th>
                <th className="py-2 pl-3 text-right font-medium">Итого результат</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {sortedForRanking.map((inst) => {
                const fees = -(inst.commissionsBase + inst.taxesBase);
                return (
                  <tr
                    key={inst.ticker}
                    onClick={() => onSelectTicker(selectedTicker === inst.ticker ? null : inst.ticker)}
                    className="cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40"
                  >
                    <td className="py-2.5 pr-3">
                      <span className="font-mono-num font-semibold text-slate-900 dark:text-slate-100">
                        {inst.ticker}
                      </span>
                      <span className="ml-2 text-slate-500 dark:text-slate-400">
                        {inst.sourceTickers && inst.sourceTickers.length > 1
                          ? `${inst.name} (${inst.sourceTickers.join(', ')})`
                          : inst.name}
                      </span>
                    </td>
                    <td
                      className={`py-2.5 px-3 text-right font-mono-num ${
                        inst.unrealizedPnlBase >= 0
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-red-600 dark:text-red-400'
                      }`}
                    >
                      {formatMoney(inst.unrealizedPnlBase, baseCurrency, { signed: true })}
                    </td>
                    <td
                      className={`py-2.5 px-3 text-right font-mono-num ${
                        inst.realizedPnlBase >= 0
                          ? 'text-slate-700 dark:text-slate-300'
                          : 'text-red-600 dark:text-red-400'
                      }`}
                    >
                      {formatMoney(inst.realizedPnlBase, baseCurrency, { signed: true })}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono-num text-blue-700 dark:text-blue-400">
                      {formatMoney(inst.dividendsBase, baseCurrency, { signed: inst.dividendsBase > 0 })}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono-num text-slate-500 dark:text-slate-400">
                      {formatMoney(fees, baseCurrency)}
                    </td>
                    <td
                      className={`py-2.5 pl-3 text-right font-mono-num font-semibold ${
                        inst.totalReturnBase >= 0
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-red-600 dark:text-red-400'
                      }`}
                    >
                      {formatMoney(inst.totalReturnBase, baseCurrency, { signed: true })}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
