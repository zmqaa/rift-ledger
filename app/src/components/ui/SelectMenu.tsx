import { useId, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";

type SelectOption = { value: string; label: string };

export function SelectMenu({ label, value, options, onChange, showLabel = false, active = false, disabled = false }: {
  label: string;
  value: string;
  options: readonly SelectOption[];
  onChange: (value: string) => void;
  showLabel?: boolean;
  active?: boolean;
  disabled?: boolean;
}) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const search = useRef({ prefix: "", time: 0 });
  const [open, setOpen] = useState(false);
  const selected = options.find((option) => option.value === value) ?? options[0];
  const selectedLabel = selected?.label ?? "暂无选项";

  function close() {
    menu.current?.hidePopover();
    trigger.current?.focus();
  }

  return <div className={showLabel ? "select-menu form-field" : "select-menu"}>
    {showLabel && <span className="field-label" aria-hidden="true">{label}</span>}
    <button ref={trigger} type="button" className="field-control select-trigger" popoverTarget={id}
      aria-haspopup="listbox" aria-expanded={open} aria-controls={id}
      aria-label={`${label}：${selectedLabel}`} data-active={active} disabled={disabled || !selected}
      onKeyDown={(event) => {
        if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
        event.preventDefault();
        menu.current?.showPopover();
      }}>
      <span title={selectedLabel}>{selectedLabel}</span>
      <ChevronDown size={16} aria-hidden="true" />
    </button>
    <div ref={menu} id={id} popover="auto" role="listbox" aria-label={label} className="field-popover select-options"
      onToggle={(event) => {
        const nextOpen = event.newState === "open";
        setOpen(nextOpen);
        if (nextOpen) {
          search.current.prefix = "";
          event.currentTarget.querySelector<HTMLButtonElement>('[aria-selected="true"]')?.focus();
        }
      }}
      onKeyDown={(event) => {
        if (event.key === "Tab") {
          close();
          return;
        }
        const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="option"]'));
        const focused = items.indexOf(document.activeElement as HTMLButtonElement);
        let next: number;
        switch (event.key) {
          case "ArrowDown": next = (focused + 1) % items.length; break;
          case "ArrowUp": next = (focused + items.length - 1) % items.length; break;
          case "Home": next = 0; break;
          case "End": next = items.length - 1; break;
          default: {
            if (event.key.length !== 1 || event.key === " " || event.ctrlKey || event.metaKey || event.altKey) return;
            const time = performance.now();
            const prefix = (time - search.current.time < 650 ? search.current.prefix : "") + event.key.toLowerCase();
            search.current = { prefix, time };
            next = options.findIndex((option) => option.label.toLowerCase().startsWith(prefix));
          }
        }
        event.preventDefault();
        items[next]?.focus();
      }}>
      {options.map((option) => <button key={option.value} type="button" role="option"
        aria-selected={option.value === selected?.value} tabIndex={-1} onClick={() => {
          close();
          onChange(option.value);
        }}>
        <span>{option.label}</span>
        {option.value === selected?.value && <Check size={17} aria-hidden="true" />}
      </button>)}
    </div>
  </div>;
}
