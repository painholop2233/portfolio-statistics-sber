import React, { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Briefcase,
  FileUp,
  LayoutDashboard,
  ListOrdered,
  Menu,
  Moon,
  Sun,
  TrendingUp,
  TrendingDown,
  Wallet,
  X,
} from 'lucide-react';
import type { CurrencyCode, ParsedTransaction, PortfolioReport } from './types/portfolio';
import { SAMPLE_REPORTS } from './data/sampleReports';
import { computePortfolioSummary, getDefaultFxRates } from './utils/portfolioMath';
import { formatMoney, formatPercent } from './utils/formatters';
import { PortfolioTimelineChart } from './components/charts/PortfolioTimelineChart';
import { InstrumentReturnChart } from './components/charts/InstrumentReturnChart';
import { AllocationChart } from './components/charts/AllocationChart';
import { HoldingsTable } from './components/HoldingsTable';
import { TransactionsLedger } from './components/TransactionsLedger';
import { CashFlowView } from './components/CashFlowView';
import { ImportView } from './components/ImportView';
import { InstrumentDetailPanel } from './components/InstrumentDetailPanel';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineIndicator } from './components/OfflineIndicator';
import { extractFuturesTicker } from './utils/sberParser';

type NavTab = 'overview' | 'returns' | 'holdings' | 'cashflow' | 'transactions' | 'import';

const STORAGE_REPORTS_KEY = 'finscope_reports_v1';
const STORAGE_ACTIVE_KEY = 'finscope_active_id_v1';
const STORAGE_THEME_KEY = 'finscope_theme_v1';
const STORAGE_SBER_DEMO_MIGRATION_KEY = 'finscope_sber_demo_added_v1';
const STORAGE_GROUP_FUTURES_KEY = 'finscope_group_futures_v1';

const BOGUS_ROW_RE =
  /^(итого|всего|в\s*т\.?\s*ч\.?|в\s*том\s*числе|стоимость\s*портфеля|оценка\s*портфеля|total)\b|\b(репо|repo)\b|,\s*всего\b|итого\s*(по|:|,)/i;

function sanitizeStoredReport(report: PortfolioReport): PortfolioReport {
  let changed = false;
  const seenOpenTickers = new Set<string>();
  const cleanedTx: ParsedTransaction[] = [];

  for (const tx of report.transactions) {
    const labelJoined = `${tx.ticker ?? ''} ${tx.name ?? ''} ${tx.notes ?? ''}`.trim();
    if (BOGUS_ROW_RE.test(labelJoined) || BOGUS_ROW_RE.test(tx.name ?? '') || BOGUS_ROW_RE.test(tx.ticker ?? '')) {
      changed = true;
      continue;
    }

    let nextTx = tx;
    const futuresCode =
      extractFuturesTicker(tx.name) ||
      extractFuturesTicker(tx.ticker) ||
      extractFuturesTicker(tx.notes ?? '');

    if (
      futuresCode &&
      (tx.ticker === 'ASSET' ||
        tx.ticker === 'OTHER' ||
        !tx.ticker ||
        /^ФЬЮЧЕРС|^КОНТРАКТ/i.test(tx.ticker) ||
        tx.assetClass !== 'Фьючерсы')
    ) {
      changed = true;
      nextTx = {
        ...tx,
        ticker: futuresCode.toUpperCase(),
        assetClass: 'Фьючерсы' as const,
      };
    }

    // Deduplicate opening balance rows if multiple summary tables previously emitted them
    if (nextTx.id.startsWith('sb_open_') || nextTx.notes === 'Входящий остаток на начало периода') {
      if (seenOpenTickers.has(nextTx.ticker)) {
        changed = true;
        continue;
      }
      seenOpenTickers.add(nextTx.ticker);
    }

    cleanedTx.push(nextTx);
  }

  // Clean up mismatched futures customPrices (points vs RUB > 4x)
  const cleanedPrices = { ...report.customPrices };
  for (const [ticker, price] of Object.entries(cleanedPrices)) {
    const sampleFuturesTx = cleanedTx.find(
      (t) => t.ticker === ticker && t.assetClass === 'Фьючерсы' && t.price > 0
    );
    if (
      sampleFuturesTx &&
      price > 0 &&
      Math.max(price / sampleFuturesTx.price, sampleFuturesTx.price / price) > 4
    ) {
      delete cleanedPrices[ticker];
      changed = true;
    }
  }

  if (!changed) return report;
  return { ...report, transactions: cleanedTx, customPrices: cleanedPrices };
}

function loadInitialReports(): PortfolioReport[] {
  const sberDemo = SAMPLE_REPORTS[0];
  const needsSberMigration = !localStorage.getItem(STORAGE_SBER_DEMO_MIGRATION_KEY);

  try {
    const raw = localStorage.getItem(STORAGE_REPORTS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        const cleaned = parsed.map(sanitizeStoredReport);
        if (needsSberMigration && sberDemo && !cleaned.some((r) => r.id === sberDemo.id)) {
          return [sberDemo, ...cleaned];
        }
        return cleaned;
      }
    }
  } catch {
    // ignore storage errors
  }
  return SAMPLE_REPORTS;
}

export default function App() {
  const [reports, setReports] = useState<PortfolioReport[]>(loadInitialReports);
  const [activeReportId, setActiveReportId] = useState<string>(() => {
    const needsSberMigration = !localStorage.getItem(STORAGE_SBER_DEMO_MIGRATION_KEY);
    if (needsSberMigration) {
      return SAMPLE_REPORTS[0]?.id ?? '';
    }
    const saved = localStorage.getItem(STORAGE_ACTIVE_KEY);
    const list = loadInitialReports();
    if (saved && list.some((r) => r.id === saved)) return saved;
    return list[0]?.id ?? '';
  });

  useEffect(() => {
    if (!localStorage.getItem(STORAGE_SBER_DEMO_MIGRATION_KEY)) {
      localStorage.setItem(STORAGE_SBER_DEMO_MIGRATION_KEY, '1');
    }
  }, []);

  const [activeTab, setActiveTab] = useState<NavTab>('overview');
  const [selectedTicker, setSelectedTicker] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    const saved = localStorage.getItem(STORAGE_THEME_KEY);
    return saved === 'dark';
  });
  const [groupFuturesByBase, setGroupFuturesByBase] = useState<boolean>(() => {
    try {
      return localStorage.getItem(STORAGE_GROUP_FUTURES_KEY) === '1';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) root.classList.add('dark');
    else root.classList.remove('dark');
    localStorage.setItem(STORAGE_THEME_KEY, darkMode ? 'dark' : 'light');
  }, [darkMode]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_GROUP_FUTURES_KEY, groupFuturesByBase ? '1' : '0');
    } catch {
      // ignore storage errors
    }
  }, [groupFuturesByBase]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_REPORTS_KEY, JSON.stringify(reports));
    } catch {
      // ignore quota
    }
  }, [reports]);

  useEffect(() => {
    localStorage.setItem(STORAGE_ACTIVE_KEY, activeReportId);
  }, [activeReportId]);

  const activeReport = useMemo(
    () => reports.find((r) => r.id === activeReportId) ?? reports[0] ?? null,
    [reports, activeReportId]
  );

  const hasFutures = useMemo(
    () => Boolean(activeReport?.transactions.some((t) => t.assetClass === 'Фьючерсы')),
    [activeReport]
  );

  const summary = useMemo(
    () =>
      activeReport
        ? computePortfolioSummary(activeReport, { groupFuturesByBase })
        : null,
    [activeReport, groupFuturesByBase]
  );

  const handleToggleGroupFutures = () => {
    setGroupFuturesByBase((prev) => !prev);
    setSelectedTicker(null);
  };

  const selectedInstrument = useMemo(() => {
    if (!selectedTicker || !summary) return null;
    return summary.instruments.find((i) => i.ticker === selectedTicker) ?? null;
  }, [selectedTicker, summary]);

  const handleUpdatePrice = (ticker: string, newPrice: number) => {
    if (!activeReport) return;
    setReports((prev) =>
      prev.map((rep) =>
        rep.id === activeReport.id
          ? {
              ...rep,
              customPrices: { ...rep.customPrices, [ticker]: newPrice },
            }
          : rep
      )
    );
  };

  const handleChangeBaseCurrency = (curr: CurrencyCode) => {
    if (!activeReport) return;
    setReports((prev) =>
      prev.map((rep) =>
        rep.id === activeReport.id
          ? {
              ...rep,
              baseCurrency: curr,
              fxRates: getDefaultFxRates(curr),
            }
          : rep
      )
    );
  };

  const handleAddTransaction = (tx: ParsedTransaction) => {
    if (!activeReport) return;
    setReports((prev) =>
      prev.map((rep) =>
        rep.id === activeReport.id
          ? {
              ...rep,
              transactions: [...rep.transactions, tx],
            }
          : rep
      )
    );
  };

  const handleDeleteTransaction = (txId: string) => {
    if (!activeReport) return;
    setReports((prev) =>
      prev.map((rep) =>
        rep.id === activeReport.id
          ? {
              ...rep,
              transactions: rep.transactions.filter((t) => t.id !== txId),
            }
          : rep
      )
    );
  };

  const handleUpdateTransactionTicker = (txId: string, newTicker: string) => {
    if (!activeReport) return;
    setReports((prev) =>
      prev.map((rep) =>
        rep.id === activeReport.id
          ? {
              ...rep,
              transactions: rep.transactions.map((t) =>
                t.id === txId ? { ...t, ticker: newTicker } : t
              ),
            }
          : rep
      )
    );
  };

  const handleImportComplete = (newRep: PortfolioReport, mergeIntoActive: boolean) => {
    if (mergeIntoActive && activeReport) {
      setReports((prev) =>
        prev.map((rep) =>
          rep.id === activeReport.id
            ? {
                ...rep,
                transactions: [...rep.transactions, ...newRep.transactions],
                customPrices: { ...rep.customPrices, ...newRep.customPrices },
              }
            : rep
        )
      );
    } else {
      setReports((prev) => [newRep, ...prev]);
      setActiveReportId(newRep.id);
    }
    setSelectedTicker(null);
    setActiveTab('returns');
  };

  const handleDeleteReport = (id: string) => {
    setReports((prev) => {
      const next = prev.filter((r) => r.id !== id);
      if (activeReportId === id) {
        setActiveReportId(next[0]?.id ?? '');
      }
      return next;
    });
    setSelectedTicker(null);
  };

  const handleResetDemos = () => {
    setReports((prev) => {
      const customOnes = prev.filter(
        (r) => !SAMPLE_REPORTS.some((s) => s.id === r.id)
      );
      return [...SAMPLE_REPORTS, ...customOnes];
    });
    setActiveReportId(SAMPLE_REPORTS[0].id);
  };

  const navItems: { id: NavTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'overview', label: 'Обзор портфеля', icon: LayoutDashboard },
    { id: 'returns', label: 'Доходность инструментов', icon: BarChart3 },
    { id: 'holdings', label: 'Позиции и активы', icon: Briefcase },
    { id: 'cashflow', label: 'Движение денег', icon: Wallet },
    { id: 'transactions', label: 'Журнал операций', icon: ListOrdered },
    { id: 'import', label: 'Импорт отчётов', icon: FileUp },
  ];

  const bestInstrument = useMemo(() => {
    if (!summary || summary.instruments.length === 0) return null;
    return [...summary.instruments].sort((a, b) => b.returnPct - a.returnPct)[0];
  }, [summary]);

  const worstInstrument = useMemo(() => {
    if (!summary || summary.instruments.length === 0) return null;
    return [...summary.instruments].sort((a, b) => a.returnPct - b.returnPct)[0];
  }, [summary]);

  const foreignCurrencies = useMemo(() => {
    if (!activeReport) return [];
    const set = new Set<string>();
    for (const tx of activeReport.transactions) {
      if (tx.currency && tx.currency !== activeReport.baseCurrency) {
        set.add(tx.currency);
      }
    }
    return Array.from(set);
  }, [activeReport]);

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Mobile Sidebar Backdrop */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-950/50 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-64 flex-col border-r border-slate-200 bg-white transition-transform duration-200 lg:static lg:translate-x-0 dark:border-slate-800 dark:bg-slate-900 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex h-16 items-center justify-between border-b border-slate-200 px-5 dark:border-slate-800">
          <a
            href="#overview"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('overview');
            }}
            className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 dark:text-slate-100"
          >
            FinScope
          </a>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 lg:hidden dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Active Portfolio Switcher */}
        <div className="border-b border-slate-200 px-4 py-3.5 dark:border-slate-800">
          <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Активный отчёт
          </label>
          <select
            value={activeReport?.id ?? ''}
            onChange={(e) => {
              setActiveReportId(e.target.value);
              setSelectedTicker(null);
            }}
            disabled={reports.length === 0}
            className="mt-1.5 w-full truncate rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-medium text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          >
            {reports.map((rep) => (
              <option key={rep.id} value={rep.id}>
                {rep.name}
              </option>
            ))}
          </select>
          {activeReport && (
            <div className="mt-1.5 flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="truncate">{activeReport.broker}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-num">{activeReport.transactions.length} оп.</span>
            </div>
          )}
        </div>

        {/* Navigation */}
        <nav className="flex-1 space-y-1 px-3 py-4">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveTab(item.id);
                  setMobileMenuOpen(false);
                }}
                className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                  isActive
                    ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-400'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/60 dark:hover:text-slate-200'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Bottom PWA Install & Theme Switch */}
        <div className="space-y-2 border-t border-slate-200 p-4 dark:border-slate-800">
          <PWAInstallButton variant="sidebar" />
          <button
            type="button"
            onClick={() => setDarkMode(!darkMode)}
            className="flex w-full items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <span>{darkMode ? 'Тёмная тема' : 'Светлая тема'}</span>
            {darkMode ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Bar Contract */}
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-slate-200 bg-white/95 px-4 backdrop-blur-sm sm:px-6 dark:border-slate-800 dark:bg-slate-900/95">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden dark:text-slate-400 dark:hover:bg-slate-800"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex min-w-0 items-center gap-2 text-sm">
              <span className="text-slate-500 whitespace-nowrap shrink-0 dark:text-slate-400">
                Портфель
              </span>
              <span className="text-slate-300 dark:text-slate-700">/</span>
              <span className="truncate font-semibold text-slate-900 dark:text-slate-100">
                {activeReport?.name ?? 'Нет отчётов'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <PWAInstallButton variant="header" />
            {activeReport && (
              <select
                value={activeReport.baseCurrency}
                onChange={(e) => handleChangeBaseCurrency(e.target.value as CurrencyCode)}
                aria-label="Валюта отчёта"
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 font-mono-num text-xs font-medium text-slate-800 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <option value="RUB">RUB ₽</option>
                <option value="USD">USD $</option>
                <option value="EUR">EUR €</option>
                <option value="CNY">CNY ¥</option>
              </select>
            )}
            <button
              type="button"
              onClick={() => setActiveTab('import')}
              className="flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-700 whitespace-nowrap shrink-0"
            >
              <FileUp className="h-3.5 w-3.5" />
              Импорт отчёта
            </button>
          </div>
        </header>

        {/* Main Viewport */}
        <main className="mx-auto w-full max-w-[1360px] flex-1 p-4 sm:p-6">
          {/* Empty State if all reports deleted */}
          {(!activeReport || !summary) && activeTab !== 'import' ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-white px-6 py-16 text-center dark:border-slate-800 dark:bg-slate-900">
              <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                Пока нет загруженных брокерских отчётов
              </h2>
              <p className="mt-2 max-w-md text-sm text-slate-500 dark:text-slate-400">
                Импортируйте файл выгрузки от вашего брокера (.xlsx, .xls, .html, .csv) или загрузите
                демонстрационные портфели для проверки графиков доходности.
              </p>
              <div className="mt-6 flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setActiveTab('import')}
                  className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700"
                >
                  Импортировать отчёт
                </button>
                <button
                  type="button"
                  onClick={handleResetDemos}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  Загрузить демо-данные
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Overview View */}
              {activeTab === 'overview' && summary && activeReport && (
                <div className="flex flex-col gap-6">
                  {/* Optional FX Rate Strip for Multi-Currency Reports */}
                  {foreignCurrencies.length > 0 && (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-5 py-3 text-xs dark:border-slate-800 dark:bg-slate-900">
                      <span className="font-medium text-slate-600 dark:text-slate-400">
                        Курсы пересчёта в {activeReport.baseCurrency}:
                      </span>
                      <div className="flex flex-wrap items-center gap-4">
                        {foreignCurrencies.map((curr) => (
                          <label key={curr} className="flex items-center gap-1.5">
                            <span className="font-mono-num font-semibold text-slate-700 dark:text-slate-300">
                              1 {curr} =
                            </span>
                            <input
                              type="number"
                              step="0.01"
                              value={activeReport.fxRates[curr] ?? getDefaultFxRates(activeReport.baseCurrency)[curr] ?? 1}
                              onChange={(e) => {
                                const val = parseFloat(e.target.value);
                                if (Number.isFinite(val) && val > 0) {
                                  setReports((prev) =>
                                    prev.map((rep) =>
                                      rep.id === activeReport.id
                                        ? { ...rep, fxRates: { ...rep.fxRates, [curr]: val } }
                                        : rep
                                    )
                                  );
                                }
                              }}
                              className="w-20 rounded border border-slate-200 bg-slate-50 px-2 py-1 text-right font-mono-num text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                            />
                            <span className="font-mono-num text-slate-500">
                              {activeReport.baseCurrency}
                            </span>
                          </label>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* 4-Column KPI Strip */}
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                    <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                      <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                        Оценка портфеля
                      </div>
                      <div className="mt-2 font-mono-num text-2xl font-bold text-slate-900 dark:text-slate-100">
                        {formatMoney(
                          summary.hasCashTracking ? summary.totalAccountValue : summary.totalMarketValue,
                          summary.baseCurrency
                        )}
                      </div>
                      <div className="mt-1.5 font-mono-num text-xs text-slate-500 dark:text-slate-400">
                        {summary.hasCashTracking
                          ? `ЦБ: ${formatMoney(summary.totalMarketValue, summary.baseCurrency)} · Деньги: ${formatMoney(summary.cashBalance, summary.baseCurrency)}`
                          : `Себестоимость: ${formatMoney(summary.totalCostBasis, summary.baseCurrency)}`}
                      </div>
                    </div>

                    <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                      <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                        Совокупная доходность
                      </div>
                      <div
                        className={`mt-2 flex items-baseline gap-2 font-mono-num text-2xl font-bold ${
                          summary.totalNetReturn >= 0
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        <span>
                          {formatMoney(summary.totalNetReturn, summary.baseCurrency, { signed: true })}
                        </span>
                      </div>
                      <div className="mt-1.5 flex items-center gap-1.5 text-xs">
                        {summary.totalNetReturn >= 0 ? (
                          <TrendingUp className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                        ) : (
                          <TrendingDown className="h-3.5 w-3.5 text-red-600 dark:text-red-400" />
                        )}
                        <span
                          className={`font-mono-num font-semibold ${
                            summary.totalNetReturn >= 0
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-red-600 dark:text-red-400'
                          }`}
                        >
                          {formatPercent(summary.totalReturnPct)}
                        </span>
                        <span className="text-slate-500 dark:text-slate-400">за период</span>
                      </div>
                    </div>

                    <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                      <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                        {summary.totalVariationMargin !== 0 && summary.totalDividends === 0
                          ? 'Вариационная маржа'
                          : summary.totalVariationMargin !== 0
                          ? 'Дивиденды и вар. маржа'
                          : 'Дивиденды и купоны'}
                      </div>
                      {summary.totalVariationMargin !== 0 ? (
                        <div
                          className={`mt-2 font-mono-num text-2xl font-bold ${
                            summary.totalDividends + summary.totalVariationMargin >= 0
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-red-600 dark:text-red-400'
                          }`}
                        >
                          {formatMoney(
                            summary.totalDividends + summary.totalVariationMargin,
                            summary.baseCurrency,
                            { signed: true }
                          )}
                        </div>
                      ) : (
                        <div className="mt-2 font-mono-num text-2xl font-bold text-blue-700 dark:text-blue-400">
                          {formatMoney(summary.totalDividends, summary.baseCurrency, {
                            signed: summary.totalDividends > 0,
                          })}
                        </div>
                      )}
                      <div className="mt-1.5 font-mono-num text-xs text-slate-500 dark:text-slate-400">
                        Комиссии и налоги:{' '}
                        {formatMoney(
                          summary.totalCommissions + summary.totalTaxes,
                          summary.baseCurrency
                        )}
                      </div>
                    </div>

                    <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                      <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                        Лидер и аутсайдер
                      </div>
                      {bestInstrument ? (
                        <div className="mt-2 flex flex-col gap-1.5">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-mono-num font-semibold text-slate-900 dark:text-slate-100">
                              {bestInstrument.ticker}
                            </span>
                            <span className="font-mono-num font-semibold text-emerald-700 dark:text-emerald-400">
                              {formatPercent(bestInstrument.returnPct)}
                            </span>
                          </div>
                          {worstInstrument && worstInstrument.ticker !== bestInstrument.ticker && (
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-mono-num font-semibold text-slate-900 dark:text-slate-100">
                                {worstInstrument.ticker}
                              </span>
                              <span
                                className={`font-mono-num font-semibold ${
                                  worstInstrument.returnPct >= 0
                                    ? 'text-emerald-700 dark:text-emerald-400'
                                    : 'text-red-600 dark:text-red-400'
                                }`}
                              >
                                {formatPercent(worstInstrument.returnPct)}
                              </span>
                            </div>
                          )}
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            Позиций открыто: {summary.openPositionsCount}
                          </div>
                        </div>
                      ) : (
                        <div className="mt-2 text-sm text-slate-500">—</div>
                      )}
                    </div>
                  </div>

                  {/* Timeline + Allocation 2-column grid */}
                  <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                    <div className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-8 dark:border-slate-800 dark:bg-slate-900">
                      <PortfolioTimelineChart
                        timeline={summary.timeline}
                        baseCurrency={summary.baseCurrency}
                      />
                    </div>
                    <div className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-4 dark:border-slate-800 dark:bg-slate-900">
                      <AllocationChart
                        byClass={summary.allocationByClass}
                        byCurrency={summary.allocationByCurrency}
                        baseCurrency={summary.baseCurrency}
                      />
                    </div>
                  </div>

                  {/* Instrument Returns Spotlight */}
                  <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                    <InstrumentReturnChart
                      instruments={summary.instruments}
                      baseCurrency={summary.baseCurrency}
                      selectedTicker={selectedTicker}
                      onSelectTicker={setSelectedTicker}
                      hasFutures={hasFutures}
                      groupFuturesByBase={groupFuturesByBase}
                      onToggleGroupFutures={handleToggleGroupFutures}
                    />
                  </div>
                </div>
              )}

              {/* Instrument Returns Dedicated View */}
              {activeTab === 'returns' && summary && (
                <div className="flex flex-col gap-6">
                  <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                    <InstrumentReturnChart
                      instruments={summary.instruments}
                      baseCurrency={summary.baseCurrency}
                      selectedTicker={selectedTicker}
                      onSelectTicker={setSelectedTicker}
                      hasFutures={hasFutures}
                      groupFuturesByBase={groupFuturesByBase}
                      onToggleGroupFutures={handleToggleGroupFutures}
                    />
                  </div>

                  <HoldingsTable
                    instruments={summary.instruments}
                    baseCurrency={summary.baseCurrency}
                    selectedTicker={selectedTicker}
                    onSelectTicker={setSelectedTicker}
                    onUpdatePrice={handleUpdatePrice}
                    hasFutures={hasFutures}
                    groupFuturesByBase={groupFuturesByBase}
                    onToggleGroupFutures={handleToggleGroupFutures}
                    totalMarketValue={summary.totalMarketValue}
                    cashBalance={summary.cashBalance}
                    totalAccountValue={summary.totalAccountValue}
                    hasCashTracking={summary.hasCashTracking}
                  />
                </div>
              )}

              {/* Holdings View */}
              {activeTab === 'holdings' && summary && (
                <HoldingsTable
                  instruments={summary.instruments}
                  baseCurrency={summary.baseCurrency}
                  selectedTicker={selectedTicker}
                  onSelectTicker={setSelectedTicker}
                  onUpdatePrice={handleUpdatePrice}
                  hasFutures={hasFutures}
                  groupFuturesByBase={groupFuturesByBase}
                  onToggleGroupFutures={handleToggleGroupFutures}
                  totalMarketValue={summary.totalMarketValue}
                  cashBalance={summary.cashBalance}
                  totalAccountValue={summary.totalAccountValue}
                  hasCashTracking={summary.hasCashTracking}
                />
              )}

              {/* Cash Flow View */}
              {activeTab === 'cashflow' && activeReport && summary && (
                <CashFlowView
                  transactions={activeReport.transactions}
                  summary={summary}
                  fxRates={activeReport.fxRates}
                  onAddTransaction={handleAddTransaction}
                  onDeleteTransaction={handleDeleteTransaction}
                />
              )}

              {/* Transactions View */}
              {activeTab === 'transactions' && activeReport && (
                <TransactionsLedger
                  transactions={activeReport.transactions}
                  onAddTransaction={handleAddTransaction}
                  onDeleteTransaction={handleDeleteTransaction}
                  onUpdateTransactionTicker={handleUpdateTransactionTicker}
                />
              )}

              {/* Import View */}
              {activeTab === 'import' && (
                <ImportView
                  reports={reports}
                  activeReportId={activeReport?.id ?? ''}
                  onSelectReport={(id) => {
                    setActiveReportId(id);
                    setSelectedTicker(null);
                    setActiveTab('overview');
                  }}
                  onDeleteReport={handleDeleteReport}
                  onImportComplete={handleImportComplete}
                  onResetDemos={handleResetDemos}
                />
              )}
            </>
          )}
        </main>
      </div>

      {/* Instrument Detail Drawer */}
      {selectedInstrument && activeReport && summary && (
        <InstrumentDetailPanel
          key={selectedInstrument.ticker}
          instrument={selectedInstrument}
          transactions={activeReport.transactions}
          baseCurrency={summary.baseCurrency}
          onClose={() => setSelectedTicker(null)}
          onUpdatePrice={handleUpdatePrice}
        />
      )}

      <OfflineIndicator />
    </div>
  );
}
