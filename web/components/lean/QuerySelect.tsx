'use client';

import { usePathname, useRouter } from 'next/navigation';

export type QueryOption = { value: string; label: string; disabled?: boolean; group?: string };

export default function QuerySelect({
  param,
  value,
  options,
  label,
  ariaLabel,
  resetParams = [],
  className,
}: {
  param: string;
  value: string;
  options: QueryOption[];
  label: string;
  ariaLabel?: string;
  resetParams?: string[];
  className?: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const plainOptions = options.filter((option) => !option.group);
  const grouped = new Map<string, QueryOption[]>();
  for (const option of options) {
    if (!option.group) continue;
    const items = grouped.get(option.group) ?? [];
    items.push(option);
    grouped.set(option.group, items);
  }

  function renderOption(option: QueryOption) {
    return (
      <option key={option.value || 'all'} value={option.value} disabled={option.disabled}>
        {option.label}
      </option>
    );
  }

  function change(event: React.ChangeEvent<HTMLSelectElement>) {
    const params = new URLSearchParams(window.location.search);
    if (event.target.value) params.set(param, event.target.value);
    else params.delete(param);
    for (const reset of resetParams) params.delete(reset);
    const query = params.toString();
    router.push(query ? `${pathname}?${query}` : pathname, { scroll: false });
  }

  return (
    <label className={className ?? 'grid min-w-0 gap-1 text-xs font-medium text-muted-foreground'}>
      {label}
      <select
        aria-label={ariaLabel ?? label}
        className="w-full min-w-0 max-w-full truncate min-h-11 rounded-md border border-border bg-card px-2 text-sm font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-9"
        value={value}
        onChange={change}
      >
        {plainOptions.map(renderOption)}
        {Array.from(grouped.entries()).map(([group, items]) => (
          <optgroup key={group} label={group}>
            {items.map(renderOption)}
          </optgroup>
        ))}
      </select>
    </label>
  );
}
