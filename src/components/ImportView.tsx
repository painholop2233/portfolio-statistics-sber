import React, { useRef, useState } from 'react';
import { Upload, FileSpreadsheet, Download, Check, AlertCircle, Trash2 } from 'lucide-react';
import type {
  ColumnMapping,
  CurrencyCode,
  PortfolioReport,
  RawParsedSheet,
} from '../types/portfolio';
import {
  buildTransactionsFromMapping,
  parseReportFile,
} from '../utils/reportParser';
import { getDefaultFxRates } from '../utils/portfolioMath';
import { SAMPLE_CSV_TEMPLATE } from '../data/sampleReports';
import { formatDateRu } from '../utils/formatters';

interface ImportViewProps {
  reports: PortfolioReport[];
  activeReportId: string;
  onSelectReport: (id: string) => void;
  onDeleteReport: (id: string) => void;
  onImportComplete: (report: PortfolioReport, mergeIntoActive: boolean) => void;
  onResetDemos: () => void;
}

const MAPPING_FIELDS: { key: keyof ColumnMapping; label: string; required?: boolean }[] = [
  { key: 'date', label: 'Дата операции', required: true },
  { key: 'ticker', label: 'Тикер / Код ЦБ', required: true },
  { key: 'name', label: 'Наименование' },
  { key: 'type', label: 'Тип операции', required: true },
  { key: 'quantity', label: 'Количество' },
  { key: 'price', label: 'Цена сделки' },
  { key: 'amount', label: 'Сумма операции' },
  { key: 'commission', label: 'Комиссия' },
  { key: 'tax', label: 'Налог / НДФЛ' },
  { key: 'currency', label: 'Валюта' },
  { key: 'assetClass', label: 'Класс актива' },
  { key: 'marketPrice', label: 'Текущая цена' },
];

export const ImportView: React.FC<ImportViewProps> = ({
  reports,
  activeReportId,
  onSelectReport,
  onDeleteReport,
  onImportComplete,
  onResetDemos,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [currentFile, setCurrentFile] = useState<File | null>(null);
  const [parsedSheet, setParsedSheet] = useState<RawParsedSheet | null>(null);
  const [mapping, setMapping] = useState<ColumnMapping | null>(null);
  const [portfolioName, setPortfolioName] = useState('');
  const [brokerName, setBrokerName] = useState('');
  const [baseCurrency, setBaseCurrency] = useState<CurrencyCode>('RUB');
  const [mergeMode, setMergeMode] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const handleFile = async (file: File, sheetName?: string) => {
    setErrorMsg(null);
    setIsLoading(true);
    try {
      const sheet = await parseReportFile(file, sheetName);
      if (sheet.rows.length === 0 && !sheet.preExtractedTransactions?.length) {
        setErrorMsg(
          'Не удалось найти строки с операциями в выбранном листе. Проверьте формат или выберите другой лист Excel.'
        );
      }
      setCurrentFile(file);
      setParsedSheet(sheet);
      setMapping(sheet.suggestedMapping);
      if (!sheetName) {
        setPortfolioName(file.name.replace(/\.(csv|xlsx|xls|tsv|ods|txt|html|htm)$/i, ''));
        setBrokerName(sheet.detectedBroker);
        // Infer base currency from first few rows if possible
        const currCol = sheet.suggestedMapping.currency;
        if (currCol !== null && sheet.rows[0]?.[currCol]) {
          const sampleCurr = sheet.rows[0][currCol].toUpperCase();
          if (sampleCurr.includes('USD') || sampleCurr === '$') setBaseCurrency('USD');
          else if (sampleCurr.includes('EUR') || sampleCurr === '€') setBaseCurrency('EUR');
          else setBaseCurrency('RUB');
        }
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? `Ошибка чтения файла: ${err.message}`
          : 'Не удалось разобрать файл отчёта.'
      );
    } finally {
      setIsLoading(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void handleFile(file);
  };

  const handleSheetChange = (sheetName: string) => {
    if (currentFile) {
      void handleFile(currentFile, sheetName);
    }
  };

  const handleConfirmImport = () => {
    if (!parsedSheet || !mapping) return;
    const { transactions, marketPrices, cashReconciliation } = buildTransactionsFromMapping(
      parsedSheet,
      mapping
    );
    if (transactions.length === 0) {
      setErrorMsg(
        'После сопоставления колонок не найдено ни одной валидной операции. Проверьте поля «Дата», «Тикер» и «Сумма/Количество».'
      );
      return;
    }

    const newReport: PortfolioReport = {
      id: `rep_${Date.now().toString(36)}`,
      name: portfolioName.trim() || parsedSheet.fileName,
      broker: brokerName.trim() || parsedSheet.detectedBroker,
      baseCurrency,
      importedAt: new Date().toISOString(),
      transactions,
      customPrices: marketPrices,
      fxRates: getDefaultFxRates(baseCurrency),
      cashReconciliation,
    };

    onImportComplete(newReport, mergeMode);
    setParsedSheet(null);
    setCurrentFile(null);
    setMapping(null);
  };

  const handleDownloadTemplate = () => {
    const bom = '\uFEFF';
    const blob = new Blob([bom + SAMPLE_CSV_TEMPLATE], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'broker_report_template.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const previewResult =
    parsedSheet && mapping ? buildTransactionsFromMapping(parsedSheet, mapping) : null;

  return (
    <div className="flex flex-col gap-6">
      {/* Upload Dropzone */}
      <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              Импорт брокерского отчёта
            </h2>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Поддерживаются выгрузки Excel (.xlsx, .xls), HTML (.html, .htm) и CSV/TSV (UTF-8 и Windows-1251)
              от Т-Инвестиций, Сбера, ВТБ, БКС, Альфа-Инвестиций, Финама и Interactive Brokers. Все данные
              обрабатываются локально в браузере.
            </p>
          </div>
          <button
            type="button"
            onClick={handleDownloadTemplate}
            className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            <Download className="h-3.5 w-3.5" />
            Скачать шаблон CSV
          </button>
        </div>

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          onClick={() => fileInputRef.current?.click()}
          className={`mt-5 flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed px-6 py-10 text-center transition-colors ${
            isDragging
              ? 'border-blue-600 bg-blue-50/50 dark:border-blue-500 dark:bg-blue-950/20'
              : 'border-slate-300 bg-slate-50/60 hover:border-slate-400 dark:border-slate-700 dark:bg-slate-950/40 dark:hover:border-slate-600'
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,.tsv,.xlsx,.xls,.ods,.txt,.html,.htm"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleFile(f);
              e.target.value = '';
            }}
          />
          <div className="flex h-11 w-11 items-center justify-center rounded-lg border border-slate-200 bg-white text-blue-600 dark:border-slate-700 dark:bg-slate-800 dark:text-blue-400">
            <Upload className="h-5 w-5" />
          </div>
          <p className="mt-3 text-sm font-medium text-slate-900 dark:text-slate-100">
            {isLoading
              ? 'Читаем структуру отчёта...'
              : 'Перетащите файл отчёта сюда или нажмите для выбора'}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Форматы: .xlsx, .xls, .html, .htm, .csv, .tsv · Автоопределение кодировки и таблиц
          </p>
        </div>

        {errorMsg && (
          <div className="mt-4 flex items-center gap-2.5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}
      </div>

      {/* Column Mapping & Preview Step */}
      {parsedSheet && mapping && (
        <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4 dark:border-slate-800">
            <div>
              <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <FileSpreadsheet className="h-3.5 w-3.5 text-blue-600" />
                <span>{parsedSheet.fileName}</span>
                <span aria-hidden="true">·</span>
                <span>{parsedSheet.detectedBroker}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono-num">{parsedSheet.rows.length} строк</span>
              </div>
              <h3 className="mt-1 text-base font-semibold text-slate-900 dark:text-slate-100">
                Настройка и проверка колонок
              </h3>
            </div>

            {parsedSheet.sheetNames.length > 1 && (
              <div className="flex items-center gap-2">
                <label className="text-xs font-medium text-slate-600 dark:text-slate-400">
                  Лист / Таблица:
                </label>
                <select
                  value={parsedSheet.selectedSheet}
                  onChange={(e) => handleSheetChange(e.target.value)}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                >
                  {parsedSheet.sheetNames.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {/* Portfolio Metadata Inputs */}
          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                Название портфеля
              </label>
              <input
                type="text"
                value={portfolioName}
                onChange={(e) => setPortfolioName(e.target.value)}
                disabled={mergeMode}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                Брокер
              </label>
              <input
                type="text"
                value={brokerName}
                onChange={(e) => setBrokerName(e.target.value)}
                disabled={mergeMode}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                Базовая валюта анализа
              </label>
              <select
                value={baseCurrency}
                onChange={(e) => setBaseCurrency(e.target.value as CurrencyCode)}
                disabled={mergeMode}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                <option value="RUB">RUB (₽)</option>
                <option value="USD">USD ($)</option>
                <option value="EUR">EUR (€)</option>
                <option value="CNY">CNY (¥)</option>
              </select>
            </div>
          </div>

          {/* Sberbank / Multi-Table Extraction Summary */}
          {parsedSheet.parseSummary?.mode === 'sberbank' && (
            <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-xs text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200">
              <div className="font-semibold">
                Комплексный разбор отчёта Сбербанка выполнен
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-emerald-800 dark:text-emerald-300">
                <span>Сделок: <strong className="font-mono-num">{parsedSheet.parseSummary.tradesCount}</strong></span>
                <span aria-hidden="true">·</span>
                <span>Дивидендов, купонов и удержаний: <strong className="font-mono-num">{parsedSheet.parseSummary.cashFlowsCount}</strong></span>
                <span aria-hidden="true">·</span>
                <span>Рыночных оценок в портфеле: <strong className="font-mono-num">{parsedSheet.parseSummary.positionsCount}</strong></span>
                {parsedSheet.parseSummary.openingPositionsCount > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>Входящих остатков: <strong className="font-mono-num">{parsedSheet.parseSummary.openingPositionsCount}</strong></span>
                  </>
                )}
              </div>
            </div>
          )}

          {/* Column Mapping Selectors (shown unless pre-extracted) */}
          {!parsedSheet.preExtractedTransactions && (
            <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {MAPPING_FIELDS.map((field) => (
                <div key={field.key}>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                    {field.label}
                    {field.required && <span className="ml-1 text-red-500">*</span>}
                  </label>
                  <select
                    value={mapping[field.key] ?? -1}
                    onChange={(e) => {
                      const val = parseInt(e.target.value, 10);
                      setMapping((prev) =>
                        prev ? { ...prev, [field.key]: val >= 0 ? val : null } : prev
                      );
                    }}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  >
                    <option value={-1}>— Не выбрано —</option>
                    {parsedSheet.headers.map((h, idx) => (
                      <option key={idx} value={idx}>
                        {h}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
          )}

          {/* Live Parsed Preview */}
          {previewResult && (
            <div className="mt-5">
              <div className="mb-2 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>
                  Распознано операций:{' '}
                  <strong className="font-mono-num text-slate-900 dark:text-slate-100">
                    {previewResult.transactions.length}
                  </strong>
                </span>
                <span>Предпросмотр первых 5 записей</span>
              </div>
              <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400">
                      <th className="px-3 py-2 font-medium">Дата</th>
                      <th className="px-3 py-2 font-medium">Тикер</th>
                      <th className="px-3 py-2 font-medium">Операция</th>
                      <th className="px-3 py-2 text-right font-medium">Кол-во</th>
                      <th className="px-3 py-2 text-right font-medium">Цена</th>
                      <th className="px-3 py-2 text-right font-medium">Сумма</th>
                      <th className="px-3 py-2 font-medium">Валюта</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {previewResult.transactions.slice(0, 5).map((tx) => (
                      <tr key={tx.id}>
                        <td className="px-3 py-2 font-mono-num text-slate-600 dark:text-slate-300">
                          {formatDateRu(tx.date)}
                        </td>
                        <td className="px-3 py-2 font-mono-num font-semibold text-slate-900 dark:text-slate-100">
                          {tx.ticker}
                        </td>
                        <td className="px-3 py-2 text-slate-700 dark:text-slate-300">
                          {tx.type === 'buy'
                            ? 'Покупка'
                            : tx.type === 'sell'
                            ? 'Продажа'
                            : tx.type === 'dividend'
                            ? 'Дивиденд'
                            : tx.type === 'coupon'
                            ? 'Купон'
                            : tx.type === 'tax'
                            ? 'Налог'
                            : tx.type === 'commission'
                            ? 'Комиссия'
                            : tx.type === 'variation_margin'
                            ? 'Вар. маржа'
                            : tx.type === 'deposit'
                            ? 'Пополнение'
                            : tx.type === 'withdrawal'
                            ? 'Вывод'
                            : tx.type}
                        </td>
                        <td className="px-3 py-2 text-right font-mono-num">{tx.quantity}</td>
                        <td className="px-3 py-2 text-right font-mono-num">{tx.price.toFixed(2)}</td>
                        <td className="px-3 py-2 text-right font-mono-num">{tx.amount.toFixed(2)}</td>
                        <td className="px-3 py-2 font-mono-num">{tx.currency}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="mt-5 flex flex-wrap items-center justify-between gap-4 pt-2">
            <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
              <input
                type="checkbox"
                checked={mergeMode}
                onChange={(e) => setMergeMode(e.target.checked)}
                disabled={reports.length === 0}
                className="rounded border-slate-300 text-blue-600"
              />
              <span>Добавить сделки в текущий активный портфель вместо создания нового</span>
            </label>

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  setParsedSheet(null);
                  setCurrentFile(null);
                  setMapping(null);
                }}
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Отмена
              </button>
              <button
                type="button"
                onClick={handleConfirmImport}
                className="flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-700 whitespace-nowrap shrink-0"
              >
                <Check className="h-3.5 w-3.5" />
                Импортировать и анализировать
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Saved Portfolios List */}
      <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Сохранённые портфели и отчёты
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Переключайтесь между загруженными счетами или восстановите демонстрационные отчёты
            </p>
          </div>
          <button
            type="button"
            onClick={onResetDemos}
            className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 whitespace-nowrap shrink-0 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            Восстановить демо-отчёты
          </button>
        </div>

        <div className="mt-4 divide-y divide-slate-100 dark:divide-slate-800">
          {reports.map((rep) => {
            const isActive = rep.id === activeReportId;
            return (
              <div
                key={rep.id}
                className="flex flex-wrap items-center justify-between gap-3 py-3"
              >
                <button
                  type="button"
                  onClick={() => onSelectReport(rep.id)}
                  className="flex flex-col text-left"
                >
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {rep.name}
                    </span>
                    {isActive && (
                      <span className="text-xs font-medium text-blue-600 dark:text-blue-400">
                        · Активный
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span>{rep.broker}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-num">{rep.baseCurrency}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-num">{rep.transactions.length} операций</span>
                    <span aria-hidden="true">·</span>
                    <span>Импорт {formatDateRu(rep.importedAt)}</span>
                  </div>
                </button>

                <div className="flex items-center gap-2">
                  {!isActive && (
                    <button
                      type="button"
                      onClick={() => onSelectReport(rep.id)}
                      className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      Открыть
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onDeleteReport(rep.id)}
                    title="Удалить портфель"
                    className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
