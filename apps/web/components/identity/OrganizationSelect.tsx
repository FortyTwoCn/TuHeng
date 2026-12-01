'use client';
import { useEffect, useId, useRef, useState } from 'react';
import { ChevronDown, X } from 'lucide-react';
import { TermPeriod, TermStatusBadge } from '../organization/TermPresentation';
import {
  useOrganizationOptions,
  type OrganizationOption,
  type OptionKind,
} from './useOrganizationOptions';
export type { OrganizationOption } from './useOrganizationOptions';
function optionText(o: OrganizationOption) {
  return [o.name, o.loginId ?? o.code].filter(Boolean).join(' · ');
}
export function OrganizationSelect({
  schoolId,
  kind,
  label,
  name,
  required = false,
  initial,
  onSelect,
  disabled = false,
  empty = '请选择',
  exclude = [],
}: {
  schoolId: string;
  kind: Exclude<OptionKind, 'class-candidates'>;
  label: string;
  name: string;
  required?: boolean;
  initial?: OrganizationOption;
  onSelect?: (id: string) => void;
  disabled?: boolean;
  empty?: string;
  exclude?: string[];
}) {
  const id = useId(),
    input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false),
    [query, setQuery] = useState(''),
    [page, setPage] = useState(0),
    [selected, setSelected] = useState(initial),
    [active, setActive] = useState(-1);
  const { items, loading, more, error } = useOrganizationOptions({
    schoolId,
    kind,
    query,
    page,
    open,
  });
  const options = items.filter((i) => !exclude.includes(i.id) && !i.archived);
  const activeId = open && options[active] ? id + '-' + active : undefined;
  useEffect(() => {
    input.current?.setCustomValidity(required && !selected ? '请从候选列表选择一项。' : '');
  }, [required, selected]);
  useEffect(() => {
    if (activeId) document.getElementById(activeId)?.scrollIntoView({ block: 'nearest' });
  }, [activeId]);
  function close() {
    setOpen(false);
    setQuery('');
    setPage(0);
    setActive(-1);
  }
  function choose(item: OrganizationOption) {
    setSelected(item);
    onSelect?.(item.id);
    close();
  }
  function clear() {
    setSelected(undefined);
    setQuery('');
    setPage(0);
    setActive(-1);
    onSelect?.('');
  }
  return (
    <div
      className="organization-choice"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) close();
      }}
    >
      <label htmlFor={id}>{label}</label>
      <input type="hidden" name={name} value={selected?.id ?? ''} disabled={disabled} />
      <div className="org-combo-input">
        <input
          ref={input}
          id={id}
          role="combobox"
          autoComplete="off"
          aria-required={required}
          disabled={disabled}
          aria-controls={id + '-options'}
          aria-expanded={open}
          aria-autocomplete="list"
          aria-activedescendant={activeId}
          value={open ? query : selected ? optionText(selected) : query}
          placeholder={selected ? optionText(selected) : empty}
          onFocus={() => {
            setOpen(true);
            setActive(-1);
          }}
          onClick={() => setOpen(true)}
          onChange={(e) => {
            if (selected) clear();
            setQuery(e.target.value);
            setOpen(true);
            setPage(0);
            setActive(-1);
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault();
              setOpen(true);
              setActive((i) =>
                e.key === 'ArrowDown' ? Math.min(i + 1, options.length - 1) : Math.max(0, i - 1),
              );
            }
            if (e.key === 'Enter' && open) {
              e.preventDefault();
              if (options[active]) choose(options[active]);
            }
            if (e.key === 'Escape' && open) {
              e.preventDefault();
              e.stopPropagation();
              close();
            }
          }}
        />
        {selected && !disabled && (
          <button
            type="button"
            aria-label={'清空' + label}
            onClick={() => {
              clear();
              input.current?.focus();
            }}
          >
            <X size={16} />
          </button>
        )}
        <button
          type="button"
          disabled={disabled}
          aria-label={'展开' + label}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            if (open) close();
            else {
              input.current?.focus();
              setOpen(true);
            }
          }}
        >
          <ChevronDown size={17} />
        </button>
      </div>
      {open && (
        <div className="org-combo-menu">
          <ul role="listbox" id={id + '-options'} aria-label={label} aria-busy={loading}>
            {options.map((o, index) => (
              <li
                id={id + '-' + index}
                role="option"
                aria-selected={selected?.id === o.id}
                key={o.id}
                data-active={index === active}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => choose(o)}
              >
                <span>{optionText(o)}</span>
                {o.lifecycleStatus && <TermStatusBadge status={o.lifecycleStatus} />}
                {o.startsAt && o.endsAt && <TermPeriod startsAt={o.startsAt} endsAt={o.endsAt} />}
              </li>
            ))}
          </ul>
          {(loading || error || !options.length) && (
            <small role="status">{loading ? '正在查询…' : error || '没有匹配选项'}</small>
          )}
          {(page > 0 || more) && (
            <div className="choice-pagination">
              <button
                type="button"
                disabled={!page || loading}
                onClick={() => {
                  setPage(page - 1);
                  setActive(-1);
                  input.current?.focus();
                }}
              >
                上一页选项
              </button>
              <button
                type="button"
                disabled={!more || loading}
                onClick={() => {
                  setPage(page + 1);
                  setActive(-1);
                  input.current?.focus();
                }}
              >
                下一页选项
              </button>
            </div>
          )}
        </div>
      )}
      {!open && selected?.lifecycleStatus && selected.startsAt && selected.endsAt && (
        <div className="org-term-summary">
          <TermStatusBadge status={selected.lifecycleStatus} />
          <TermPeriod startsAt={selected.startsAt} endsAt={selected.endsAt} />
        </div>
      )}
    </div>
  );
}
