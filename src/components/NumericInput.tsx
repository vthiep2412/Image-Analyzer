import React, { useEffect, useState } from 'react';

interface InlineNumberFieldProps {
  id?: string;
  ariaLabel: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  suffix?: string;
  precision?: number;
  onChange: (next: number) => void;
  className?: string;
  widthClass?: string;
}

/**
 * Clickable, directly typable numeric input that syncs smoothly with external slider updates,
 * commits clamped values on Enter/Blur/live valid input, and reverts on Escape.
 */
export const InlineNumberField: React.FC<InlineNumberFieldProps> = ({
  id,
  ariaLabel,
  value,
  min,
  max,
  step = 1,
  suffix = '',
  precision,
  onChange,
  className = '',
  widthClass = 'w-14',
}) => {
  const formatVal = (v: number) =>
    precision != null ? v.toFixed(precision) : String(Math.round(v * 100) / 100);

  const [draft, setDraft] = useState<string>(() => formatVal(value));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) {
      setDraft(formatVal(value));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, focused]);

  const commit = (raw: string) => {
    const parsed = Number(raw);
    if (Number.isFinite(parsed)) {
      const clamped = Math.max(min, Math.min(max, parsed));
      const rounded = precision != null ? Number(clamped.toFixed(precision)) : clamped;
      onChange(rounded);
      setDraft(formatVal(rounded));
    } else {
      setDraft(formatVal(value));
    }
  };

  return (
    <span
      className={`inline-flex items-center gap-0.5 rounded bg-[#0B0F17] border border-[#253042] focus-within:border-amber-500 px-1.5 py-0.5 transition-colors ${className}`}
    >
      <input
        id={id}
        type="number"
        aria-label={ariaLabel}
        min={min}
        max={max}
        step={step}
        value={draft}
        onFocus={(e) => {
          setFocused(true);
          e.currentTarget.select();
        }}
        onBlur={() => {
          setFocused(false);
          commit(draft);
        }}
        onChange={(e) => {
          const nextStr = e.target.value;
          setDraft(nextStr);
          const parsed = Number(nextStr);
          if (nextStr !== '' && nextStr !== '-' && Number.isFinite(parsed)) {
            const clamped = Math.max(min, Math.min(max, parsed));
            onChange(precision != null ? Number(clamped.toFixed(precision)) : clamped);
          }
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            commit(draft);
            e.currentTarget.blur();
          } else if (e.key === 'Escape') {
            setDraft(formatVal(value));
            e.currentTarget.blur();
          }
        }}
        className={`${widthClass} bg-transparent text-right text-xs font-mono text-amber-300 tabular-nums focus:outline-none no-spinners`}
      />
      {suffix && (
        <span className="text-[11px] font-mono text-slate-400 select-none">{suffix}</span>
      )}
    </span>
  );
};

interface NumericSliderControlProps {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  suffix?: string;
  precision?: number;
  onChange: (next: number) => void;
  resetValue?: number;
}

/**
 * Combined slider + directly typable numeric input for any adjustable parameter.
 */
export const NumericSliderControl: React.FC<NumericSliderControlProps> = ({
  id,
  label,
  value,
  min,
  max,
  step = 1,
  suffix = '',
  precision,
  onChange,
  resetValue,
}) => {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2 text-xs">
        <label htmlFor={`${id}-input`} className="text-slate-300 truncate">
          {label}
        </label>
        <div className="flex items-center gap-1.5 shrink-0">
          {resetValue != null && value !== resetValue && (
            <button
              type="button"
              onClick={() => onChange(resetValue)}
              title={`Reset ${label} to ${resetValue}${suffix}`}
              className="text-[10px] font-mono text-slate-500 hover:text-amber-400 cursor-pointer"
            >
              {resetValue}
              {suffix}
            </button>
          )}
          <InlineNumberField
            id={`${id}-input`}
            ariaLabel={`${label} value`}
            value={value}
            min={min}
            max={max}
            step={step}
            suffix={suffix}
            precision={precision}
            onChange={onChange}
          />
        </div>
      </div>
      <input
        id={id}
        aria-label={`${label} slider`}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full forensic-slider"
      />
    </div>
  );
};
