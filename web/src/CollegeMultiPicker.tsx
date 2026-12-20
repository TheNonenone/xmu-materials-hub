import { useEffect, useId, useRef, useState } from 'react';
import { COLLEGES } from './lib/colleges';
import { MAX_COLLEGES, cleanCollegeName } from '../../shared/colleges';

interface CollegeMultiPickerProps {
  values: string[];
  onChange: (values: string[]) => void;
  placeholder?: string;
  ariaLabel?: string;
}

/**
 * 学院多选输入：可输入过滤受控学院列表，也可添加自定义名称（如「其他」）。
 * 已选学院以可移除的标签显示；候选可连续点选多个，适合“可能学院”不确定的场景。
 */
export default function CollegeMultiPicker({
  values,
  onChange,
  placeholder,
  ariaLabel = '学院',
}: CollegeMultiPickerProps) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();

  useEffect(() => {
    const onDocumentMouseDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onDocumentFocusIn = (e: FocusEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDocumentMouseDown);
    document.addEventListener('focusin', onDocumentFocusIn);
    return () => {
      document.removeEventListener('mousedown', onDocumentMouseDown);
      document.removeEventListener('focusin', onDocumentFocusIn);
    };
  }, []);

  const q = query.trim();
  const matches = COLLEGES.filter((c) => !values.includes(c) && (!q || c.includes(q)));
  const custom = cleanCollegeName(q);
  const showCustom = Boolean(custom) && !(COLLEGES as readonly string[]).includes(custom) && !values.includes(custom);
  const options: { value: string; label: string }[] = [
    ...matches.map((c) => ({ value: c, label: c })),
    ...(showCustom ? [{ value: custom, label: `添加自定义学院：${custom}` }] : []),
  ];
  const activeIndex = Math.min(active, Math.max(0, options.length - 1));

  function remove(name: string) {
    onChange(values.filter((v) => v !== name));
  }

  function choose(option: { value: string; label: string }) {
    const name = cleanCollegeName(option.value);
    if (!name || values.includes(name) || values.length >= MAX_COLLEGES) {
      setQuery('');
      return;
    }
    const next = [...values, name];
    onChange(next);
    setQuery('');
    setActive(0);
    setOpen(true);
  }

  return (
    <div className="college-picker college-multi" ref={rootRef}>
      <div
        className="college-multi-box"
        onMouseDown={(e) => {
          const target = e.target as HTMLElement;
          if (target.closest('button') || target === inputRef.current) return;
          // 点标签之间的空白处也能继续输入；阻止 label 默认行为造成重复聚焦。
          e.preventDefault();
          inputRef.current?.focus();
        }}
      >
        {values.map((name) => (
          <span className="college-chip" key={name}>
            {name}
            <button
              type="button"
              className="college-chip-remove"
              aria-label={`移除学院 ${name}`}
              onClick={() => remove(name)}
            >
              ×
            </button>
          </span>
        ))}
        <input
          ref={inputRef}
          className="input college-multi-input"
          value={query}
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-label={ariaLabel}
          placeholder={values.length > 0 ? '继续添加…' : (placeholder ?? '输入或选择学院')}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
            setActive(0);
          }}
          onFocus={() => {
            setOpen(true);
            setActive(0);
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
              } else if (q) {
                e.preventDefault();
              }
            } else if (e.key === 'Escape') {
              setOpen(false);
            } else if (e.key === 'Backspace' && !query && values.length > 0) {
              remove(values[values.length - 1]!);
            }
          }}
        />
      </div>
      {open ? (
        <ul className="college-menu" role="listbox" id={listId} aria-label={ariaLabel}>
          {options.map((option, i) => (
            <li
              key={option.value}
              role="option"
              aria-selected={false}
              className={`college-option ${i === activeIndex ? 'active' : ''}`}
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setActive(i)}
              onClick={() => choose(option)}
            >
              {option.label}
            </li>
          ))}
          {options.length === 0 ? (
            <li className="college-empty">
              {values.length >= MAX_COLLEGES ? '已达到学院数量上限' : '没有更多匹配的学院'}
            </li>
          ) : null}
        </ul>
      ) : null}
    </div>
  );
}
