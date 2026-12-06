import React, { useMemo } from 'react';
import { CalendarRange, RotateCcw } from 'lucide-react';

export interface TrendsDateRangeBarProps {
  fromMonth: string; // 'YYYY-MM' or ''
  toMonth: string;   // 'YYYY-MM' or ''
  availableMonths: string[]; // sorted ascending 'YYYY-MM'
  onChange: (from: string, to: string) => void;
}

const MONTHS_ES = [
  { value: '01', short: 'Ene', full: 'Enero' },
  { value: '02', short: 'Feb', full: 'Febrero' },
  { value: '03', short: 'Mar', full: 'Marzo' },
  { value: '04', short: 'Abr', full: 'Abril' },
  { value: '05', short: 'May', full: 'Mayo' },
  { value: '06', short: 'Jun', full: 'Junio' },
  { value: '07', short: 'Jul', full: 'Julio' },
  { value: '08', short: 'Ago', full: 'Agosto' },
  { value: '09', short: 'Sep', full: 'Septiembre' },
  { value: '10', short: 'Oct', full: 'Octubre' },
  { value: '11', short: 'Nov', full: 'Noviembre' },
  { value: '12', short: 'Dic', full: 'Diciembre' }
];

export function formatMonthKeyEs(monthKey: string, style: 'short' | 'full' = 'short'): string {
  if (!monthKey || !/^\d{4}-\d{2}$/.test(monthKey)) return monthKey;
  const [year, m] = monthKey.split('-');
  const found = MONTHS_ES.find((item) => item.value === m);
  if (!found) return monthKey;
  return `${style === 'full' ? found.full : found.short} ${year}`;
}

export function formatRangeSummary(fromMonth: string, toMonth: string, availableMonths: string[]): string {
  if (!fromMonth && !toMonth) {
    if (availableMonths.length === 0) return 'Sin registros';
    if (availableMonths.length === 1) return formatMonthKeyEs(availableMonths[0], 'full');
    return `Todo el histórico (${formatMonthKeyEs(availableMonths[0])} – ${formatMonthKeyEs(
      availableMonths[availableMonths.length - 1]
    )})`;
  }
  if (fromMonth && toMonth) {
    if (fromMonth === toMonth) return formatMonthKeyEs(fromMonth, 'full');
    return `${formatMonthKeyEs(fromMonth)} – ${formatMonthKeyEs(toMonth)}`;
  }
  if (fromMonth) return `Desde ${formatMonthKeyEs(fromMonth, 'full')}`;
  return `Hasta ${formatMonthKeyEs(toMonth, 'full')}`;
}

function shiftMonth(monthKey: string, deltaMonths: number): string {
  const [yStr, mStr] = monthKey.split('-');
  const d = new Date(parseInt(yStr, 10), parseInt(mStr, 10) - 1 + deltaMonths, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export const TrendsDateRangeBar: React.FC<TrendsDateRangeBarProps> = ({
  fromMonth,
  toMonth,
  availableMonths,
  onChange
}) => {
  const earliestMonth = availableMonths[0] || `${new Date().getFullYear()}-01`;
  const latestMonth =
    availableMonths[availableMonths.length - 1] ||
    `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}`;

  const yearOptions = useMemo(() => {
    const years = new Set<string>([
      String(new Date().getFullYear() - 1),
      String(new Date().getFullYear()),
      String(new Date().getFullYear() + 1)
    ]);
    availableMonths.forEach((mk) => {
      const y = mk.slice(0, 4);
      if (/^\d{4}$/.test(y)) years.add(y);
    });
    if (fromMonth && /^\d{4}-\d{2}$/.test(fromMonth)) years.add(fromMonth.slice(0, 4));
    if (toMonth && /^\d{4}-\d{2}$/.test(toMonth)) years.add(toMonth.slice(0, 4));
    return Array.from(years).sort();
  }, [availableMonths, fromMonth, toMonth]);

  const effectiveFrom = fromMonth || earliestMonth;
  const effectiveTo = toMonth || latestMonth;

  const [fromYear, fromM] = effectiveFrom.split('-');
  const [toYear, toM] = effectiveTo.split('-');

  const isFiltered = Boolean(fromMonth || toMonth);

  const handleFromChange = (newYear: string, newMonth: string) => {
    const nextFrom = `${newYear}-${newMonth}`;
    const currentTo = toMonth || latestMonth;
    if (nextFrom > currentTo) {
      onChange(nextFrom, nextFrom);
    } else {
      onChange(nextFrom, currentTo);
    }
  };

  const handleToChange = (newYear: string, newMonth: string) => {
    const nextTo = `${newYear}-${newMonth}`;
    const currentFrom = fromMonth || earliestMonth;
    if (nextTo < currentFrom) {
      onChange(nextTo, nextTo);
    } else {
      onChange(currentFrom, nextTo);
    }
  };

  const lastMonthRange = { from: latestMonth, to: latestMonth };
  const last3MonthsRange = { from: shiftMonth(latestMonth, -2), to: latestMonth };
  const latestYear = latestMonth.slice(0, 4);
  const fullYearRange = { from: `${latestYear}-01`, to: `${latestYear}-12` };

  const activePreset = !isFiltered
    ? 'ALL'
    : fromMonth === lastMonthRange.from && toMonth === lastMonthRange.to
      ? 'LAST_1'
      : fromMonth === last3MonthsRange.from && toMonth === last3MonthsRange.to
        ? 'LAST_3'
        : fromMonth === fullYearRange.from && toMonth === fullYearRange.to
          ? 'YEAR'
          : 'CUSTOM';

  return (
    <div className="max-w-5xl mx-auto bg-white border border-slate-200 rounded-xl px-6 py-4 space-y-4">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-center text-brand-blue shrink-0 mt-0.5">
            <CalendarRange className="w-4 h-4" />
          </div>
          <div className="space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold text-slate-900">
                Rango de Fechas (Mes / Año)
              </h2>
              <span aria-hidden="true" className="text-slate-300">·</span>
              <span className="text-xs font-medium text-brand-blue">
                {formatRangeSummary(fromMonth, toMonth, availableMonths)}
              </span>
            </div>
            <p className="text-xs text-slate-500">
              Filtra dinámicamente el Reporte Ejecutivo Mensual y la curva de Tendencias por Operador.
            </p>
          </div>
        </div>

        {/* Quick range segmented selector */}
        <div
          role="group"
          aria-label="Accesos rápidos de período"
          className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start lg:self-center overflow-x-auto max-w-full"
        >
          <button
            type="button"
            onClick={() => onChange('', '')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activePreset === 'ALL'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Todo
          </button>
          <button
            type="button"
            onClick={() => onChange(lastMonthRange.from, lastMonthRange.to)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activePreset === 'LAST_1'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Último mes
          </button>
          <button
            type="button"
            onClick={() => onChange(last3MonthsRange.from, last3MonthsRange.to)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activePreset === 'LAST_3'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Últimos 3 meses
          </button>
          <button
            type="button"
            onClick={() => onChange(fullYearRange.from, fullYearRange.to)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activePreset === 'YEAR'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Año {latestYear}
          </button>
        </div>
      </div>

      {/* Month / Year selectors row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-slate-100">
        <div className="flex flex-wrap items-center gap-3">
          {/* Desde */}
          <div className="flex items-center gap-2">
            <span className="text-xs font-medium text-slate-500 whitespace-nowrap">Desde</span>
            <div className="flex items-center bg-slate-50 border border-slate-200 rounded-lg overflow-hidden focus-within:border-brand-blue focus-within:bg-white">
              <select
                aria-label="Mes desde"
                value={fromM}
                onChange={(e) => handleFromChange(fromYear, e.target.value)}
                className="px-2.5 py-1.5 text-xs font-medium text-slate-800 bg-transparent outline-none cursor-pointer"
              >
                {MONTHS_ES.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.full}
                  </option>
                ))}
              </select>
              <span className="h-4 w-px bg-slate-200" aria-hidden="true" />
              <select
                aria-label="Año desde"
                value={fromYear}
                onChange={(e) => handleFromChange(e.target.value, fromM)}
                className="px-2.5 py-1.5 text-xs font-mono tabular-nums font-medium text-slate-800 bg-transparent outline-none cursor-pointer"
              >
                {yearOptions.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <span className="text-xs text-slate-400 hidden sm:inline" aria-hidden="true">
            &rarr;
          </span>

          {/* Hasta */}
          <div className="flex items-center gap-2">
            <span className="text-xs font-medium text-slate-500 whitespace-nowrap">Hasta</span>
            <div className="flex items-center bg-slate-50 border border-slate-200 rounded-lg overflow-hidden focus-within:border-brand-blue focus-within:bg-white">
              <select
                aria-label="Mes hasta"
                value={toM}
                onChange={(e) => handleToChange(toYear, e.target.value)}
                className="px-2.5 py-1.5 text-xs font-medium text-slate-800 bg-transparent outline-none cursor-pointer"
              >
                {MONTHS_ES.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.full}
                  </option>
                ))}
              </select>
              <span className="h-4 w-px bg-slate-200" aria-hidden="true" />
              <select
                aria-label="Año hasta"
                value={toYear}
                onChange={(e) => handleToChange(e.target.value, toM)}
                className="px-2.5 py-1.5 text-xs font-mono tabular-nums font-medium text-slate-800 bg-transparent outline-none cursor-pointer"
              >
                {yearOptions.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {availableMonths.length > 0 && (
            <span className="text-[11px] text-slate-400 font-mono tabular-nums whitespace-nowrap">
              Datos: {formatMonthKeyEs(earliestMonth)} – {formatMonthKeyEs(latestMonth)}
            </span>
          )}
          {isFiltered && (
            <button
              type="button"
              onClick={() => onChange('', '')}
              className="px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Limpiar filtro</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
