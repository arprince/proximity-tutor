import { useId } from "react";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { cn } from "@/lib/utils";

export interface PillOption<T> {
  value: T;
  label: string;
}

interface PillRadioProps<T extends number> {
  legend: string;
  legendClassName?: string;
  options: readonly PillOption<T>[];
  /** Null until the learner picks one: nothing is chosen for them. */
  value: T | null;
  onChange: (value: T) => void;
  disabled?: boolean;
  className?: string;
}

/** One choice from a row of pills. The radio group speaks in strings; callers get their own type back. */
export function PillRadio<T extends number>({ legend, legendClassName = "", options, value, onChange, disabled = false, className = "" }: PillRadioProps<T>) {
  const legendId = useId();
  const pick = (picked: string): void => {
    const option = options.find((o) => String(o.value) === picked);
    if (option) onChange(option.value);
  };
  return (
    <RadioGroup aria-labelledby={legendId} value={value === null ? "" : String(value)} onValueChange={pick} disabled={disabled} className={cn("flex flex-wrap items-center gap-2", className)}>
      <span id={legendId} className={legendClassName}>
        {legend}
      </span>
      {options.map((option) => (
        <Label
          key={option.value}
          className="cursor-pointer gap-1.5 rounded-full border bg-surface px-2.5 py-1 text-base leading-normal font-normal has-data-[state=checked]:border-ink has-data-[state=checked]:font-bold has-disabled:cursor-not-allowed has-disabled:opacity-60"
        >
          <RadioGroupItem value={String(option.value)} />
          {option.label}
        </Label>
      ))}
    </RadioGroup>
  );
}
