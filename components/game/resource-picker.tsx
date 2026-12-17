"use client";

import { MinusIcon, PlusIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { RESOURCE_LABEL } from "@/lib/client/labels";
import { RESOURCES, type ResourceCount } from "@/lib/game/types";

/** Steppers for choosing a number of each resource, capped per resource. */
export function ResourcePicker({
  value,
  onChange,
  max,
}: {
  value: ResourceCount;
  onChange: (next: ResourceCount) => void;
  max: ResourceCount | number;
}) {
  return (
    <ul className="grid grid-cols-1 gap-1.5">
      {RESOURCES.map((r) => {
        const cap = typeof max === "number" ? max : max[r];
        return (
          <li key={r} className="flex items-center justify-between gap-2">
            <span className="text-sm">
              {RESOURCE_LABEL[r].emoji} {RESOURCE_LABEL[r].name}
              {typeof max !== "number" && <span className="ml-1 text-muted-foreground">/ {cap}</span>}
            </span>
            <span className="flex items-center gap-1">
              <Button
                size="icon"
                variant="outline"
                aria-label={`${RESOURCE_LABEL[r].name} 빼기`}
                disabled={value[r] <= 0}
                onClick={() => onChange({ ...value, [r]: value[r] - 1 })}
              >
                <MinusIcon />
              </Button>
              <span className="w-6 text-center font-mono tabular-nums">{value[r]}</span>
              <Button
                size="icon"
                variant="outline"
                aria-label={`${RESOURCE_LABEL[r].name} 더하기`}
                disabled={value[r] >= cap}
                onClick={() => onChange({ ...value, [r]: value[r] + 1 })}
              >
                <PlusIcon />
              </Button>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

export function ResourceList({ value }: { value: ResourceCount }) {
  const items = RESOURCES.filter((r) => value[r] > 0);
  if (!items.length) return <span className="text-muted-foreground">없음</span>;
  return (
    <span className="inline-flex flex-wrap gap-x-2">
      {items.map((r) => (
        <span key={r}>
          {RESOURCE_LABEL[r].emoji}
          {value[r]}
        </span>
      ))}
    </span>
  );
}
