import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Search, X } from 'lucide-react';
import {
  normalizeSearchKey,
  type MultiSelectOption,
} from '../utils/reportFilters';

export interface MultiSelectDropdownProps {
  id: string;
  label?: string;
  placeholder: string;
  options: MultiSelectOption[];
  selectedValues: string[];
  onChange: (next: string[]) => void;
  /** Plural corto para resumen compacto, ej. "tallas", "equipos", "vendedores" */
  unitPlural?: string;
  /** Muestra siempre el mini-buscador interno (ej. Equipo(s)) */
  alwaysShowSearch?: boolean;
  /** Alinea el panel desplegable al borde derecho (útil en columnas derechas) */
  alignRight?: boolean;
  /** Control opcional para mantener un solo dropdown abierto a la vez */
  isOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  searchPlaceholder?: string;
  testId?: string;
}

export function formatMultiSelectLabel(
  selectedValues: string[],
  options: MultiSelectOption[],
  placeholder: string,
  unitPlural = 'selec.',
): { displayText: string; fullTitle: string } {
  if (selectedValues.length === 0) {
    return { displayText: placeholder, fullTitle: placeholder };
  }

  const labelByValue = new Map<string, string>();
  for (const opt of options) {
    labelByValue.set(opt.value, opt.label);
  }
  const selectedLabels = selectedValues.map((v) => labelByValue.get(v) ?? v);
  const fullTitle = selectedLabels.join(', ');

  if (selectedLabels.length === 1) {
    return { displayText: selectedLabels[0], fullTitle };
  }

  if (
    selectedLabels.length === 2 &&
    selectedLabels.every((lbl) => lbl.length <= 5)
  ) {
    return { displayText: selectedLabels.join(', '), fullTitle };
  }

  return {
    displayText: `${selectedLabels.length} ${unitPlural}`,
    fullTitle,
  };
}

export function MultiSelectDropdown({
  id,
  label,
  placeholder,
  options,
  selectedValues,
  onChange,
  unitPlural = 'selec.',
  alwaysShowSearch = false,
  alignRight = false,
  isOpen: controlledOpen,
  onOpenChange,
  searchPlaceholder = 'Buscar...',
  testId,
}: MultiSelectDropdownProps) {
  const [internalOpen, setInternalOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [computedAlignRight, setComputedAlignRight] = useState(alignRight);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const isOpen = controlledOpen !== undefined ? controlledOpen : internalOpen;

  const setOpen = (next: boolean) => {
    if (controlledOpen === undefined) {
      setInternalOpen(next);
    }
    onOpenChange?.(next);
    if (!next) {
      setQuery('');
    }
  };

  // Auto-alinea a la derecha si el contenedor está cerca del borde derecho del viewport
  useEffect(() => {
    if (!isOpen) return;
    if (alignRight) {
      setComputedAlignRight(true);
      return;
    }
    const el = containerRef.current;
    if (!el || typeof window === 'undefined') return;
    const rect = el.getBoundingClientRect();
    const minPanelWidth = 250;
    const overflowsRight = rect.left + minPanelWidth > window.innerWidth - 16;
    setComputedAlignRight(overflowsRight);
  }, [isOpen, alignRight]);

  // Cierre por clic/pointer fuera y tecla Escape
  useEffect(() => {
    if (!isOpen) return;

    const handlePointerDown = (event: PointerEvent | MouseEvent) => {
      const target = event.target as Node | null;
      if (containerRef.current && target && !containerRef.current.contains(target)) {
        setOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setOpen(false);
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const showSearch = alwaysShowSearch || options.length > 6;

  useEffect(() => {
    if (isOpen && showSearch) {
      // Pequeño diferimiento para no interrumpir el click de apertura
      const timer = window.setTimeout(() => {
        searchInputRef.current?.focus();
      }, 20);
      return () => window.clearTimeout(timer);
    }
  }, [isOpen, showSearch]);

  const selectedSet = useMemo(() => new Set(selectedValues), [selectedValues]);

  const filteredOptions = useMemo(() => {
    const normQuery = normalizeSearchKey(query);
    if (!normQuery) return options;
    return options.filter((opt) =>
      normalizeSearchKey(opt.label).includes(normQuery),
    );
  }, [options, query]);

  const { displayText, fullTitle } = useMemo(
    () =>
      formatMultiSelectLabel(
        selectedValues,
        options,
        placeholder,
        unitPlural,
      ),
    [selectedValues, options, placeholder, unitPlural],
  );

  const hasSelection = selectedValues.length > 0;

  const handleToggleOption = (value: string) => {
    if (selectedSet.has(value)) {
      onChange(selectedValues.filter((v) => v !== value));
    } else {
      onChange([...selectedValues, value]);
    }
  };

  const handleSelectAllVisible = () => {
    const normQuery = normalizeSearchKey(query);
    if (!normQuery) {
      onChange(options.map((opt) => opt.value));
      return;
    }
    const next = new Set(selectedValues);
    for (const opt of filteredOptions) {
      next.add(opt.value);
    }
    onChange(Array.from(next));
  };

  const handleClear = () => {
    onChange([]);
  };

  const listboxId = `${id}-listbox`;

  return (
    <div
      ref={containerRef}
      className={`relative ${isOpen ? 'z-50' : 'z-0'}`}
    >
      <button
        id={id}
        type="button"
        data-testid={testId}
        aria-expanded={isOpen}
        aria-haspopup="listbox"
        aria-controls={listboxId}
        title={fullTitle}
        onClick={() => setOpen(!isOpen)}
        className={`flex w-full min-h-[38px] items-center justify-between gap-2 rounded-lg border px-2.5 text-left text-xs transition-colors focus:outline-none ${
          hasSelection
            ? 'border-blue-500/80 bg-blue-500/10 font-medium text-white dark:bg-blue-500/15'
            : isOpen
              ? 'border-blue-500 bg-[#070D19] text-white'
              : 'border-slate-700 bg-[#070D19] text-slate-200 hover:border-slate-600'
        }`}
      >
        <span className="truncate">{displayText}</span>
        <span className="flex items-center gap-1 shrink-0">
          {hasSelection && (
            <span
              className="inline-flex h-4 min-w-[16px] items-center justify-center rounded bg-blue-600 px-1 font-mono-num text-[10px] font-bold text-white"
              aria-hidden="true"
            >
              {selectedValues.length}
            </span>
          )}
          <ChevronDown
            className={`h-3.5 w-3.5 text-slate-400 transition-transform ${
              isOpen ? 'rotate-180 text-blue-400' : ''
            }`}
            aria-hidden="true"
          />
        </span>
      </button>

      {isOpen && (
        <div
          id={listboxId}
          role="listbox"
          aria-multiselectable="true"
          aria-label={label || placeholder}
          className={`absolute top-full z-50 mt-1.5 w-full min-w-[230px] max-w-[calc(100vw-2rem)] rounded-xl border border-slate-700 bg-[#0D1526] shadow-2xl shadow-black/50 ${
            computedAlignRight ? 'right-0' : 'left-0'
          }`}
        >
          {showSearch && (
            <div className="border-b border-slate-800 p-2">
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={searchPlaceholder}
                  aria-label={`Buscar en ${label || placeholder}`}
                  className="w-full min-h-[34px] rounded-lg border border-slate-700 bg-[#070D19] pl-8 pr-7 text-xs text-white focus:border-blue-500 focus:outline-none"
                />
                {query && (
                  <button
                    type="button"
                    aria-label="Limpiar búsqueda interna"
                    onClick={() => setQuery('')}
                    className="absolute right-1.5 top-1.5 rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
                  >
                    <X className="h-3 w-3" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Acciones rápidas: Todas / Limpiar */}
          <div className="flex items-center justify-between gap-2 border-b border-slate-800 bg-[#080E1C] px-2.5 py-1.5">
            <button
              type="button"
              onClick={handleSelectAllVisible}
              disabled={filteredOptions.length === 0}
              className="rounded px-2 py-1 text-[11px] font-semibold text-blue-400 transition-colors hover:bg-blue-500/15 hover:text-blue-300 disabled:opacity-40 disabled:pointer-events-none"
            >
              {query.trim() ? 'Agregar visibles' : 'Todas'}
            </button>
            <button
              type="button"
              onClick={handleClear}
              disabled={!hasSelection}
              className="rounded px-2 py-1 text-[11px] font-semibold text-slate-300 transition-colors hover:bg-slate-800 hover:text-white disabled:opacity-40 disabled:pointer-events-none"
            >
              Limpiar
            </button>
          </div>

          <div className="max-h-60 overflow-y-auto py-1">
            {filteredOptions.length === 0 ? (
              <p className="px-3 py-4 text-center text-xs text-slate-400">
                Sin coincidencias para "{query.trim()}".
              </p>
            ) : (
              filteredOptions.map((opt) => {
                const checked = selectedSet.has(opt.value);
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="option"
                    aria-selected={checked}
                    onClick={() => handleToggleOption(opt.value)}
                    className={`flex w-full min-h-[40px] sm:min-h-[34px] items-center gap-2.5 px-3 py-1.5 text-left text-xs transition-colors ${
                      checked
                        ? 'bg-blue-500/15 font-medium text-white'
                        : 'text-slate-200 hover:bg-slate-800/70'
                    }`}
                  >
                    <span
                      className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors ${
                        checked
                          ? 'border-blue-500 bg-blue-600 text-white'
                          : 'border-slate-600 bg-[#070D19]'
                      }`}
                      aria-hidden="true"
                    >
                      {checked && <Check className="h-3 w-3 stroke-[3]" />}
                    </span>
                    <span className="truncate">{opt.label}</span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
