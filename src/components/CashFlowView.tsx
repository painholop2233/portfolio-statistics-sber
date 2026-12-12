import React, { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Download,
  Plus,
  Search,
  Trash2,
  Wallet,
} from 'lucide-react';
import type {
  CurrencyCode,
  ParsedTransaction,
  PortfolioSummary,
} from '../types/portfolio';
import { formatDateRu, formatMoney } from '../utils/formatters';
import { getDefaultFxRates } from '../utils/portfolioMath';

interface CashFlowViewProps {
  transactions: ParsedTransaction[];
  summary: PortfolioSummary;
  fxRates: Record<string, number>;
  onAddTransaction: (tx: ParsedTransaction) => void;
  onDeleteTransaction: (id: string) => void;
}

type CashFilter = 'ALL' | 'DEPOSIT' | 'WITHDRAWAL' | 'OPENING';

function isOpeningCashTx(tx: ParsedTransaction): boolean {
  if (tx.type !== 'deposit') return false;
  if (tx.id.startsWith('sb_cash_open_')) return true;
  const notes = (tx.notes ?? '').toLowerCase();
  const name = (tx.name ?? '').toLowerCase();
  return notes.includes('входящий остаток') || name.includes('входящий остаток');
}

function getCashSignedAmount(tx: ParsedTransaction): number {
  switch (tx.type) {
    case 'deposit':
    case 'dividend':
    case 'coupon':
      return tx.amount;
    case 'withdrawal':
    case 'commission':
    case 'tax':
      return -tx.amount;
    case 'variation_margin':
      return tx.amount;
    default:
      return 0;
  }
}

function getCashOperationLabel(tx: ParsedTransaction): string {
  if (isOpeningCashTx(tx)) return 'Входящий остаток';
  switch (tx.type) {
    case 'deposit':
      return 'Пополнение';
    case 'withdrawal':
      return 'Снятие / Вывод';
    case 'dividend':
      return 'Дивиденд';
    case 'coupon':
      return 'Купон';
    case 'variation_margin':
      return 'Вар. маржа';
    case 'commission':
      return 'Комиссия';
    case 'tax':
      return 'Налог';
    default:
      return tx.type;
  }
}

export const CashFlowView: React.FC<CashFlowViewProps> = ({
  transactions,
  summary,
  fxRates,
  onAddTransaction,
  onDeleteTransaction,
}) => {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<CashFilter>('ALL');
  const [includeOtherCash, setIncludeOtherCash] = useState(false);
  const [showForm, setShowForm] = useState(false);

  const [newType, setNewType] = useState<'deposit' | 'withdrawal'>('deposit');
  const [newDate, setNewDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [newAmount, setNewAmount] = useState('50000');
  const [newCurrency, setNewCurrency] = useState<CurrencyCode>(summary.baseCurrency);
  const [newNotes, setNewNotes] = useState('');

  const mergedFx = useMemo(
    () => ({
      ...getDefaultFxRates(summary.baseCurrency),
      ...fxRates,
      [summary.baseCurrency]: 1,
    }),
    [summary.baseCurrency, fxRates]
  );

  const getFx = (curr: string): number => mergedFx[curr] ?? 1;

  const stats = useMemo(() => {
    let openingCashBase = 0;
    let openingCount = 0;
    let periodDepositsBase = 0;
    let depositsCount = 0;
    let withdrawalsBase = 0;
    let withdrawalsCount = 0;

    for (const tx of transactions) {
      const fx = getFx(tx.currency);
      if (tx.type === 'deposit') {
        if (isOpeningCashTx(tx)) {
          openingCashBase += tx.amount * fx;
          openingCount++;
        } else {
          periodDepositsBase += tx.amount * fx;
          depositsCount++;
        }
      } else if (tx.type === 'withdrawal') {
        withdrawalsBase += tx.amount * fx;
        withdrawalsCount++;
      }
    }

    return {
      openingCashBase,
      openingCount,
      periodDepositsBase,
      depositsCount,
      withdrawalsBase,
      withdrawalsCount,
      netFlowBase: periodDepositsBase - withdrawalsBase,
    };
  }, [transactions, mergedFx]);

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...transactions]
      .filter((tx) => {
        if (tx.type === 'deposit' || tx.type === 'withdrawal') return true;
        if (!includeOtherCash) return false;
        return (
          tx.type === 'dividend' ||
          tx.type === 'coupon' ||
          tx.type === 'variation_margin' ||
          tx.type === 'commission' ||
          tx.type === 'tax'
        );
      })
      .filter((tx) => {
        if (filter === 'ALL') return true;
        if (filter === 'OPENING') return isOpeningCashTx(tx);
        if (filter === 'DEPOSIT') return tx.type === 'deposit' && !isOpeningCashTx(tx);
        if (filter === 'WITHDRAWAL') return tx.type === 'withdrawal';
        return true;
      })
      .filter((tx) => {
        if (!q) return true;
        const hay = `${tx.ticker} ${tx.name} ${tx.notes ?? ''} ${tx.currency}`.toLowerCase();
        return hay.includes(q);
      })
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [transactions, search, filter, includeOtherCash]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const amount = Math.abs(parseFloat(newAmount.replace(/\s+/g, '').replace(',', '.')) || 0);
    if (!Number.isFinite(amount) || amount <= 0) return;

    const isDep = newType === 'deposit';
    const defaultLabel = isDep ? 'Пополнение брокерского счёта' : 'Вывод денежных средств';
    const description = newNotes.trim() || defaultLabel;

    onAddTransaction({
      id: `manual_cash_${Date.now().toString(36)}`,
      date: newDate,
      ticker: newCurrency,
      name: description,
      assetClass: 'Валюта',
      type: newType,
      quantity: 0,
      price: 0,
      amount,
      commission: 0,
      tax: 0,
      currency: newCurrency,
      notes: description,
    });

    setNewNotes('');
    setShowForm(false);
  };

  const handleExportCsv = () => {
    const header = `Дата;Операция;Описание;Валюта;Сумма;В ${summary.baseCurrency}`;
    const lines = rows.map((tx) => {
      const signed = getCashSignedAmount(tx);
      const signedBase = signed * getFx(tx.currency);
      const desc = (tx.notes || tx.name || tx.ticker).replace(/;/g, ',');
      return [
        tx.date,
        getCashOperationLabel(tx),
        desc,
        tx.currency,
        signed.toFixed(2),
        signedBase.toFixed(2),
      ].join(';');
    });
    const blob = new Blob(['\uFEFF' + [header, ...lines].join('\n')], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'dvizhenie_deneg.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const totalAccountDisplay = summary.hasCashTracking
    ? summary.totalAccountValue
    : summary.totalMarketValue;

  return (
    <div className="flex flex-col gap-6">
      {/* 4-Column KPI Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Пополнения за период</span>
            <ArrowDownLeft className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
          </div>
          <div className="mt-2 font-mono-num text-2xl font-bold text-emerald-700 dark:text-emerald-400">
            {formatMoney(stats.periodDepositsBase, summary.baseCurrency, {
              signed: stats.periodDepositsBase > 0,
            })}
          </div>
          <div className="mt-1.5 font-mono-num text-xs text-slate-500 dark:text-slate-400">
            Операций: {stats.depositsCount}
            {stats.openingCount > 0
              ? ` · Вх. остаток: ${formatMoney(stats.openingCashBase, summary.baseCurrency)}`
              : ''}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Снятия / выводы</span>
            <ArrowUpRight className="h-4 w-4 text-red-600 dark:text-red-400" />
          </div>
          <div className="mt-2 font-mono-num text-2xl font-bold text-red-600 dark:text-red-400">
            {stats.withdrawalsBase > 0
              ? formatMoney(-stats.withdrawalsBase, summary.baseCurrency, { signed: true })
              : formatMoney(0, summary.baseCurrency)}
          </div>
          <div className="mt-1.5 font-mono-num text-xs text-slate-500 dark:text-slate-400">
            Операций вывода: {stats.withdrawalsCount}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Чистый поток (Ввод − Вывод)
          </div>
          <div
            className={`mt-2 font-mono-num text-2xl font-bold ${
              stats.netFlowBase >= 0
                ? 'text-slate-900 dark:text-slate-100'
                : 'text-red-600 dark:text-red-400'
            }`}
          >
            {formatMoney(stats.netFlowBase, summary.baseCurrency, {
              signed: stats.netFlowBase !== 0,
            })}
          </div>
          <div className="mt-1.5 font-mono-num text-xs text-slate-500 dark:text-slate-400">
            Без учёта входящего остатка
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Все средства на счёте</span>
            <Wallet className="h-4 w-4 text-blue-600 dark:text-blue-400" />
          </div>
          <div className="mt-2 font-mono-num text-2xl font-bold text-slate-900 dark:text-slate-100">
            {formatMoney(totalAccountDisplay, summary.baseCurrency)}
          </div>
          <div className="mt-1.5 font-mono-num text-xs text-slate-500 dark:text-slate-400">
            {summary.hasCashTracking
              ? `Деньги: ${formatMoney(summary.cashBalance, summary.baseCurrency)} · ЦБ: ${formatMoney(summary.totalMarketValue, summary.baseCurrency)}`
              : `В бумагах: ${formatMoney(summary.totalMarketValue, summary.baseCurrency)}`}
          </div>
        </div>
      </div>

      {/* Currency Cash Breakdown */}
      {summary.hasCashTracking && summary.cashByCurrency.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white px-5 py-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Свободные денежные остатки по валютам
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                Учитываются в полной оценке портфеля вместе со стоимостью ценных бумаг и НКД
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-6">
              {summary.cashByCurrency.map((item) => (
                <div key={item.currency} className="text-right">
                  <div className="font-mono-num text-xs text-slate-500 dark:text-slate-400">
                    Остаток {item.currency}
                  </div>
                  <div className="font-mono-num text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {formatMoney(item.balance, item.currency)}
                  </div>
                  {item.currency !== summary.baseCurrency && (
                    <div className="font-mono-num text-[11px] text-slate-400">
                      ≈ {formatMoney(item.balanceBase, summary.baseCurrency)}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Cash Movements Table Card */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Движение денег: снятия и пополнения
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Зачисления, выводы средств и входящие денежные остатки по счёту ({rows.length})
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Поиск по описанию..."
                className="w-44 rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-3 text-xs text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>

            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800/80">
              {(
                [
                  { id: 'ALL', label: 'Все' },
                  { id: 'DEPOSIT', label: 'Пополнения' },
                  { id: 'WITHDRAWAL', label: 'Снятия' },
                  { id: 'OPENING', label: 'Вх. остаток' },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setFilter(item.id)}
                  className={`whitespace-nowrap shrink-0 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                    filter === item.id
                      ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-slate-100'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={handleExportCsv}
              className="flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Download className="h-3.5 w-3.5" />
              Экспорт CSV
            </button>

            <button
              type="button"
              onClick={() => setShowForm(!showForm)}
              className="flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700 whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" />
              Добавить операцию
            </button>
          </div>
        </div>

        <div className="pb-4">
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
            <input
              type="checkbox"
              checked={includeOtherCash}
              onChange={(e) => setIncludeOtherCash(e.target.checked)}
              className="rounded border-slate-300 text-blue-600"
            />
            <span>Показать также дивиденды, купоны, вариационную маржу, комиссии и налоги</span>
          </label>
        </div>

        {/* Manual Deposit / Withdrawal Form */}
        {showForm && (
          <form
            onSubmit={handleSubmit}
            className="mb-5 grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-4 sm:grid-cols-6 dark:border-slate-800 dark:bg-slate-950/50"
          >
            <div>
              <label className="block text-[11px] font-medium text-slate-500">Тип операции</label>
              <select
                value={newType}
                onChange={(e) => setNewType(e.target.value as 'deposit' | 'withdrawal')}
                className="mt-1 w-full rounded border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="deposit">Пополнение (+)</option>
                <option value="withdrawal">Снятие / Вывод (−)</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-500">Дата</label>
              <input
                type="date"
                required
                value={newDate}
                onChange={(e) => setNewDate(e.target.value)}
                className="mt-1 w-full rounded border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-500">Сумма *</label>
              <input
                type="text"
                required
                value={newAmount}
                onChange={(e) => setNewAmount(e.target.value)}
                placeholder="50000"
                className="mt-1 w-full rounded border border-slate-200 bg-white px-2.5 py-1.5 font-mono-num text-xs dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-500">Валюта</label>
              <select
                value={newCurrency}
                onChange={(e) => setNewCurrency(e.target.value as CurrencyCode)}
                className="mt-1 w-full rounded border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="RUB">RUB ₽</option>
                <option value="USD">USD $</option>
                <option value="EUR">EUR €</option>
                <option value="CNY">CNY ¥</option>
                <option value="HKD">HKD</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-medium text-slate-500">Комментарий</label>
              <div className="mt-1 flex gap-2">
                <input
                  type="text"
                  value={newNotes}
                  onChange={(e) => setNewNotes(e.target.value)}
                  placeholder="Например: Перевод с карты"
                  className="w-full rounded border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                />
                <button
                  type="submit"
                  className="shrink-0 rounded bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700"
                >
                  Сохранить
                </button>
              </div>
            </div>
          </form>
        )}

        {/* Table */}
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-y border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                <th className="py-2.5 pr-3 font-medium">Дата</th>
                <th className="py-2.5 px-3 font-medium">Операция</th>
                <th className="py-2.5 px-3 font-medium">Описание</th>
                <th className="py-2.5 px-3 text-right font-medium">Валюта</th>
                <th className="py-2.5 px-3 text-right font-medium">Сумма</th>
                <th className="py-2.5 px-3 text-right font-medium">
                  В {summary.baseCurrency}
                </th>
                <th className="py-2.5 pl-3 text-right font-medium"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {rows.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="py-10 text-center text-sm text-slate-500 dark:text-slate-400"
                  >
                    В этом отчёте нет операций пополнения или снятия за выбранный период. Вы можете
                    добавить их вручную кнопкой «Добавить операцию».
                  </td>
                </tr>
              ) : (
                rows.map((tx) => {
                  const signed = getCashSignedAmount(tx);
                  const signedBase = signed * getFx(tx.currency);
                  const opening = isOpeningCashTx(tx);
                  const label = getCashOperationLabel(tx);
                  const description = tx.notes || tx.name || tx.ticker;
                  const toneClass = opening
                    ? 'text-slate-700 dark:text-slate-300'
                    : signed >= 0
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-red-600 dark:text-red-400';

                  return (
                    <tr
                      key={tx.id}
                      className="transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/40"
                    >
                      <td className="py-2.5 pr-3 font-mono-num whitespace-nowrap text-slate-600 dark:text-slate-400">
                        {formatDateRu(tx.date)}
                      </td>
                      <td className={`py-2.5 px-3 whitespace-nowrap font-medium ${toneClass}`}>
                        {label}
                      </td>
                      <td className="py-2.5 px-3 text-slate-800 dark:text-slate-200">
                        <div className="max-w-md truncate" title={description}>
                          {description}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono-num text-slate-500 dark:text-slate-400">
                        {tx.currency}
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right font-mono-num font-semibold whitespace-nowrap ${toneClass}`}
                      >
                        {formatMoney(signed, tx.currency, { signed: !opening && signed !== 0 })}
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right font-mono-num whitespace-nowrap ${toneClass}`}
                      >
                        {formatMoney(signedBase, summary.baseCurrency, {
                          signed: !opening && signedBase !== 0,
                        })}
                      </td>
                      <td className="py-2.5 pl-3 text-right">
                        <button
                          type="button"
                          onClick={() => onDeleteTransaction(tx.id)}
                          title="Удалить операцию"
                          className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
