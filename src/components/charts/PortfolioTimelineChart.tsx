import React, { useMemo, useState } from 'react';
import type { CurrencyCode, PortfolioTimelinePoint } from '../../types/portfolio';
import { formatMoney, formatPercent } from '../../utils/formatters';

interface PortfolioTimelineChartProps {
  timeline: PortfolioTimelinePoint[];
  baseCurrency: CurrencyCode;
}

type ChartMode = 'value' | 'pnl_abs' | 'pnl_pct';

export const PortfolioTimelineChart: React.FC<PortfolioTimelineChartProps> = ({
  timeline,
  baseCurrency,
}) => {
  const [mode, setMode] = useState<ChartMode>('value');
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const width = 760;
  const height = 280;
  const pad = { top: 20, right: 20, bottom: 32, left: 68 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const { minVal, maxVal, ticks, primaryPoints, secondaryPoints, zeroY } = useMemo(() => {
    if (timeline.length === 0) {
      return {
        minVal: 0,
        maxVal: 100,
        ticks: [0, 50, 100],
        primaryPoints: [] as { x: number; y: number }[],
        secondaryPoints: [] as { x: number; y: number }[],
        zeroY: pad.top + plotH,
      };
    }

    const vals: number[] = [];
    for (const pt of timeline) {
      if (mode === 'value') {
        vals.push(pt.portfolioValue, pt.investedCapital);
      } else if (mode === 'pnl_abs') {
        vals.push(pt.totalPnl, 0);
      } else {
        vals.push(pt.returnPct, 0);
      }
    }

    let min = Math.min(...vals);
    let max = Math.max(...vals);
    if (min === max) {
      min -= 10;
      max += 10;
    }
    const span = max - min;
    min = min - span * 0.08;
    max = max + span * 0.08;
    if (mode === 'value' && min > 0) min = 0;

    const tickCount = 4;
    const tArr: number[] = [];
    for (let i = 0; i <= tickCount; i++) {
      tArr.push(min + ((max - min) * i) / tickCount);
    }

    const getX = (i: number) =>
      timeline.length === 1
        ? pad.left + plotW / 2
        : pad.left + (i / (timeline.length - 1)) * plotW;

    const getY = (v: number) => pad.top + plotH - ((v - min) / (max - min)) * plotH;

    const pPts = timeline.map((pt, i) => ({
      x: getX(i),
      y: getY(
        mode === 'value' ? pt.portfolioValue : mode === 'pnl_abs' ? pt.totalPnl : pt.returnPct
      ),
    }));

    const sPts =
      mode === 'value'
        ? timeline.map((pt, i) => ({
            x: getX(i),
            y: getY(pt.investedCapital),
          }))
        : [];

    return {
      minVal: min,
      maxVal: max,
      ticks: tArr,
      primaryPoints: pPts,
      secondaryPoints: sPts,
      zeroY: getY(0),
    };
  }, [timeline, mode, plotW, plotH, pad.left, pad.top]);

  if (timeline.length === 0) {
    return (
      <div className="flex h-64 items-center justify-center text-sm text-slate-500 dark:text-slate-400">
        Недостаточно данных для построения графика динамики.
      </div>
    );
  }

  const linePath = primaryPoints
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(' ');

  const areaBaseY = mode === 'value' ? pad.top + plotH : Math.min(Math.max(zeroY, pad.top), pad.top + plotH);
  const areaPath =
    primaryPoints.length > 0
      ? `${linePath} L ${primaryPoints[primaryPoints.length - 1].x.toFixed(1)} ${areaBaseY.toFixed(
          1
        )} L ${primaryPoints[0].x.toFixed(1)} ${areaBaseY.toFixed(1)} Z`
      : '';

  const secPath =
    secondaryPoints.length > 0
      ? secondaryPoints
          .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
          .join(' ')
      : '';

  const activeIdx = hoverIdx !== null ? hoverIdx : timeline.length - 1;
  const activePoint = timeline[activeIdx];
  const lastIsPositive =
    mode === 'value'
      ? activePoint.portfolioValue >= activePoint.investedCapital
      : activePoint.totalPnl >= 0;

  const strokeColor =
    mode === 'value'
      ? '#2563EB'
      : lastIsPositive
      ? '#16A34A'
      : '#DC2626';

  const formatTick = (v: number) => {
    if (mode === 'pnl_pct') return `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(1)}%`;
    return formatMoney(v, baseCurrency, { compact: true, decimals: 0 });
  };

  const labelStep = Math.max(1, Math.ceil(timeline.length / 7));

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Динамика портфеля
          </h3>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span className="font-mono-num text-slate-900 dark:text-slate-200 font-medium">
              {activePoint.label}
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Стоимость:{' '}
              <strong className="font-mono-num text-slate-900 dark:text-slate-100">
                {formatMoney(activePoint.portfolioValue, baseCurrency)}
              </strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Вложено:{' '}
              <strong className="font-mono-num text-slate-700 dark:text-slate-300">
                {formatMoney(activePoint.investedCapital, baseCurrency)}
              </strong>
            </span>
            <span aria-hidden="true">·</span>
            <span
              className={`font-mono-num font-medium ${
                activePoint.totalPnl >= 0
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-red-600 dark:text-red-400'
              }`}
            >
              Доход: {formatMoney(activePoint.totalPnl, baseCurrency, { signed: true })} (
              {formatPercent(activePoint.returnPct)})
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800/80">
          <button
            type="button"
            onClick={() => setMode('value')}
            className={`whitespace-nowrap shrink-0 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              mode === 'value'
                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-slate-100'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            Стоимость
          </button>
          <button
            type="button"
            onClick={() => setMode('pnl_abs')}
            className={`whitespace-nowrap shrink-0 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              mode === 'pnl_abs'
                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-slate-100'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            Прибыль ({baseCurrency})
          </button>
          <button
            type="button"
            onClick={() => setMode('pnl_pct')}
            className={`whitespace-nowrap shrink-0 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              mode === 'pnl_pct'
                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-slate-100'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            Доходность (%)
          </button>
        </div>
      </div>

      <div className="relative w-full">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="h-auto w-full select-none overflow-visible"
          onMouseLeave={() => setHoverIdx(null)}
        >
          <defs>
            <linearGradient id="portfolioAreaGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={strokeColor} stopOpacity="0.18" />
              <stop offset="100%" stopColor={strokeColor} stopOpacity="0.01" />
            </linearGradient>
          </defs>

          {/* Horizontal Gridlines */}
          {ticks.map((t, i) => {
            const y = pad.top + plotH - ((t - minVal) / (maxVal - minVal)) * plotH;
            return (
              <g key={i}>
                <line
                  x1={pad.left}
                  x2={width - pad.right}
                  y1={y}
                  y2={y}
                  className="stroke-slate-200 dark:stroke-slate-800"
                  strokeWidth={1}
                />
                <text
                  x={pad.left - 10}
                  y={y + 4}
                  textAnchor="end"
                  className="fill-slate-500 text-[11px] font-mono dark:fill-slate-400"
                >
                  {formatTick(t)}
                </text>
              </g>
            );
          })}

          {/* Zero Baseline when in PnL modes */}
          {mode !== 'value' && zeroY >= pad.top && zeroY <= pad.top + plotH && (
            <line
              x1={pad.left}
              x2={width - pad.right}
              y1={zeroY}
              y2={zeroY}
              className="stroke-slate-400 dark:stroke-slate-600"
              strokeWidth={1}
              strokeDasharray="4 4"
            />
          )}

          {/* Area Fill */}
          {areaPath && <path d={areaPath} fill="url(#portfolioAreaGrad)" />}

          {/* Secondary Line: Invested Capital */}
          {secPath && (
            <path
              d={secPath}
              fill="none"
              className="stroke-slate-400 dark:stroke-slate-500"
              strokeWidth={1.75}
              strokeDasharray="5 4"
            />
          )}

          {/* Primary Line */}
          <path
            d={linePath}
            fill="none"
            stroke={strokeColor}
            strokeWidth={2.5}
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {/* X Axis Labels */}
          {timeline.map((pt, i) => {
            if (i % labelStep !== 0 && i !== timeline.length - 1) return null;
            const x = primaryPoints[i]?.x ?? 0;
            return (
              <text
                key={pt.date}
                x={x}
                y={height - 8}
                textAnchor="middle"
                className="fill-slate-500 text-[11px] font-mono dark:fill-slate-400"
              >
                {pt.label}
              </text>
            );
          })}

          {/* Hover Vertical Line & Points */}
          {primaryPoints[activeIdx] && (
            <g>
              <line
                x1={primaryPoints[activeIdx].x}
                x2={primaryPoints[activeIdx].x}
                y1={pad.top}
                y2={pad.top + plotH}
                className="stroke-slate-300 dark:stroke-slate-700"
                strokeWidth={1}
                strokeDasharray="3 3"
              />
              {secondaryPoints[activeIdx] && (
                <circle
                  cx={secondaryPoints[activeIdx].x}
                  cy={secondaryPoints[activeIdx].y}
                  r={4}
                  className="fill-slate-400 stroke-white dark:fill-slate-500 dark:stroke-slate-900"
                  strokeWidth={2}
                />
              )}
              <circle
                cx={primaryPoints[activeIdx].x}
                cy={primaryPoints[activeIdx].y}
                r={5}
                fill={strokeColor}
                className="stroke-white dark:stroke-slate-900"
                strokeWidth={2}
              />
            </g>
          )}

          {/* Invisible Hit Zones for Smooth Hover */}
          {primaryPoints.map((pt, i) => {
            const colW = timeline.length > 1 ? plotW / (timeline.length - 1) : plotW;
            const xStart = Math.max(pad.left, pt.x - colW / 2);
            const rectW = Math.min(width - pad.right - xStart, colW);
            return (
              <rect
                key={i}
                x={xStart}
                y={pad.top}
                width={Math.max(10, rectW)}
                height={plotH}
                fill="transparent"
                onMouseEnter={() => setHoverIdx(i)}
              />
            );
          })}
        </svg>

        {mode === 'value' && (
          <div className="mt-2 flex items-center gap-5 text-xs text-slate-500 dark:text-slate-400">
            <span className="flex items-center gap-2">
              <span className="inline-block h-0.5 w-4 bg-blue-600" />
              Оценка портфеля
            </span>
            <span className="flex items-center gap-2">
              <span className="inline-block h-0.5 w-4 border-t-2 border-dashed border-slate-400" />
              Вложенный капитал
            </span>
          </div>
        )}
      </div>
    </div>
  );
};
