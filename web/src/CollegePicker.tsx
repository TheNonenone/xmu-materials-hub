import { useEffect, useId, useRef, useState } from 'react';
import { COLLEGES } from './lib/colleges';

interface CollegePickerProps {
  value: string;
  onChange: (value: string) => void;
  onCommit?: (value: string) => void;
  allowAll?: boolean;
  placeholder?: string;
  ariaLabel?: string;
}

/**
 * 学院输入框：可以自由输入，输入内容会按「包含」匹配学院名；
 * 匹配结果用自定义下拉框展示，避免浏览器原生 datalist 在深色系统下的黑底问题。
 */
export default function CollegePicker({
  value,
  onChange,
  onCommit,
  allowAll = false,
  placeholder,
  ariaLabel = '学院',
}: CollegePickerProps) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();

  useEffect(() => {
    const onDocumentMouseDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDocumentMouseDown);
    return () => document.removeEventListener('mousedown', onDocumentMouseDown);
  }, []);

  const query = value.trim();
  const matches = COLLEGES.filter((c) => !query || c.includes(query));
  const options = [
    ...(allowAll && !query ? [{ value: '', label: '全部学院' }] : []),
    ...matches.map((c) => ({ value: c, label: c })),
  ];
  const activeIndex = Math.min(active, Math.max(0, options.length - 1));

  function commit(next: string) {
    onChange(next);
    onCommit?.(next);
    setOpen(false);
  }

  function choose(option: { value: string; label: string }) {
    commit(option.value);
    inputRef.current?.focus();
  }

  return (
    <div className="college-picker" ref={rootRef}>
      <input
        ref={inputRef}
        className="input"
        value={value}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-label={ariaLabel}
        placeholder={placeholder ?? '输入或选择学院'}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
          setActive(0);
        }}
        onFocus={() => {
          setOpen(true);
          setActive(0);
        }}
        onBlur={() => {
          setOpen(false);
          onCommit?.(value);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setOpen(true);
            setActive((i) => Math.min(i + 1, Math.max(0, options.length - 1)));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActive((i) => Math.max(i - 1, 0));
          } else if (e.key === 'Enter') {
            if (open && options[activeIndex]) {
              e.preventDefault();
              choose(options[activeIndex]!);
            } else {
              setOpen(false);
              onCommit?.(value);
            }
          } else if (e.key === 'Escape') {
            setOpen(false);
          }
        }}
      />
      {open ? (
        <ul className="college-menu" role="listbox" id={listId} aria-label={ariaLabel}>
          {options.map((option, i) => (
            <li
              key={option.value || '__all'}
              role="option"
              aria-selected={option.value === value}
              className={`college-option ${i === activeIndex ? 'active' : ''}`}
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setActive(i)}
              onClick={() => choose(option)}
            >
              {option.label}
            </li>
          ))}
          {options.length === 0 ? <li className="college-empty">没有匹配的学院，可直接输入</li> : null}
        </ul>
      ) : null}
    </div>
  );
}
