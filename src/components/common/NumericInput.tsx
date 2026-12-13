'use client';

import React, { useLayoutEffect, useRef, useState } from 'react';
import {
  formatNumericPropToDraft,
  parseDraftNumber,
  sanitizeNumericDraft,
  type NumericInputMode,
} from '@/lib/numericInput';

export interface NumericInputProps
  extends Omit<
    React.InputHTMLAttributes<HTMLInputElement>,
    'type' | 'value' | 'onChange' | 'inputMode'
  > {
  mode?: NumericInputMode;
  value: number | null | undefined;
  onChangeValue: (next: number | null) => void;
  allowNegative?: boolean;
  maxDecimals?: number;
  onBlurValidate?: (value: number | null, text: string) => void;
}

/**
 * Enterprise-grade controlled string-buffered numeric input:
 * - Uses `type="text"` + `inputMode` (`numeric` | `decimal`), preventing browser wheel/arrow mutations
 *   (e.g., accidental 500 -> 499.90 scroll stepping) and `04` leading-zero glitches.
 * - Allows full clearing via Backspace, Delete, or Ctrl+A without snapping back to `0` or `1`.
 * - Preserves trailing decimal dot / trailing zero ("499.", "499.90", "0.10") and cursor position while typing.
 */
export const NumericInput = React.forwardRef<HTMLInputElement, NumericInputProps>(
  function NumericInput(
    {
      mode = 'decimal',
      value,
      onChangeValue,
      allowNegative = false,
      maxDecimals = 2,
      onBlur,
      onFocus,
      onBlurValidate,
      disabled,
      className = '',
      ...rest
    },
    forwardedRef
  ) {
    const innerRef = useRef<HTMLInputElement | null>(null);
    const isFocusedRef = useRef(false);
    const pendingCursorRef = useRef<number | null>(null);

    const [draft, setDraft] = useState<string>(() => formatNumericPropToDraft(value, mode));
    const prevPropValueRef = useRef<number | null | undefined>(value);

    // Sync external programmatic updates (e.g., Full Payment button or Reset), while keeping live edits intact
    if (prevPropValueRef.current !== value) {
      prevPropValueRef.current = value;
      const draftParsed = parseDraftNumber(draft, { mode, allowNegative });
      const normalizedProp =
        value === undefined || value === null || !Number.isFinite(value) ? null : value;

      if (!isFocusedRef.current || draftParsed !== normalizedProp) {
        const nextExternalDraft = formatNumericPropToDraft(normalizedProp, mode);
        if (nextExternalDraft !== draft) {
          setDraft(nextExternalDraft);
        }
      }
    }

    const assignRef = (el: HTMLInputElement | null) => {
      innerRef.current = el;
      if (typeof forwardedRef === 'function') {
        forwardedRef(el);
      } else if (forwardedRef) {
        forwardedRef.current = el;
      }
    };

    useLayoutEffect(() => {
      if (pendingCursorRef.current !== null && innerRef.current && isFocusedRef.current) {
        const pos = Math.max(0, Math.min(pendingCursorRef.current, innerRef.current.value.length));
        try {
          innerRef.current.setSelectionRange(pos, pos);
        } catch {
          // Ignore if element cannot accept selection
        }
      }
      pendingCursorRef.current = null;
    });

    const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
      const raw = e.target.value;
      const rawCursor = e.target.selectionStart ?? raw.length;
      const sanitized = sanitizeNumericDraft(raw, { mode, allowNegative, maxDecimals });

      if (sanitized !== raw) {
        const delta = raw.length - sanitized.length;
        pendingCursorRef.current = Math.max(0, rawCursor - delta);
      } else {
        pendingCursorRef.current = null;
      }

      setDraft(sanitized);
      const parsed = parseDraftNumber(sanitized, { mode, allowNegative });
      prevPropValueRef.current = parsed;
      onChangeValue(parsed);
    };

    const handleFocus = (e: React.FocusEvent<HTMLInputElement>) => {
      isFocusedRef.current = true;
      onFocus?.(e);
    };

    const handleBlur = (e: React.FocusEvent<HTMLInputElement>) => {
      isFocusedRef.current = false;
      pendingCursorRef.current = null;

      let nextText = draft;
      if (nextText === '-' || nextText === '.' || nextText === '-.') {
        nextText = '';
      } else if (nextText.endsWith('.')) {
        nextText = nextText.slice(0, -1);
      }

      if (nextText !== draft) {
        setDraft(nextText);
      }

      const finalParsed = parseDraftNumber(nextText, { mode, allowNegative });
      prevPropValueRef.current = finalParsed;
      onChangeValue(finalParsed);
      onBlurValidate?.(finalParsed, nextText);
      onBlur?.(e);
    };

    return (
      <input
        {...rest}
        ref={assignRef}
        type="text"
        inputMode={mode === 'integer' ? 'numeric' : 'decimal'}
        disabled={disabled}
        value={disabled && value !== null && value !== undefined ? String(value) : draft}
        onChange={handleChange}
        onFocus={handleFocus}
        onBlur={handleBlur}
        autoComplete="off"
        className={className}
      />
    );
  }
);

