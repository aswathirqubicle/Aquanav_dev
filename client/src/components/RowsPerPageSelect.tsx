import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export const ROWS_PER_PAGE_OPTIONS = [10, 25, 50, 100] as const;
export const DEFAULT_ROWS_PER_PAGE = 10;

interface RowsPerPageSelectProps {
  value: number;
  onChange: (rows: number) => void;
  className?: string;
}

// Page-size picker shown beside a listing's pagination controls. The caller
// owns the state and is expected to go back to page 1 when the size changes.
export function RowsPerPageSelect({ value, onChange, className = "" }: RowsPerPageSelectProps) {
  return (
    <div className={`flex items-center gap-2 text-sm text-muted-foreground ${className}`}>
      <span className="whitespace-nowrap">Rows per page</span>
      <Select value={String(value)} onValueChange={(v) => onChange(Number(v))}>
        <SelectTrigger className="h-8 w-[76px]" data-testid="select-rows-per-page">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {ROWS_PER_PAGE_OPTIONS.map((n) => (
            <SelectItem key={n} value={String(n)}>
              {n}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
