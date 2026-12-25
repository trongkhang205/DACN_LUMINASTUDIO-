"use client";

import { useCallback, useState } from "react";

export function reconcileSelectedCastIds(selectedIds: string[], validProjectCharIds: string[]): string[] {
  const valid = new Set(validProjectCharIds);
  return Array.from(new Set(selectedIds.filter((id) => valid.has(id))));
}

export function useCastSelection(initialIds: string[] = []) {
  const [selectedCastIds, setSelectedCastIds] = useState<string[]>(initialIds);

  const toggleCastId = useCallback((id: string) => {
    setSelectedCastIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }, []);

  const syncWithRoster = useCallback((validProjectCharIds: string[]) => {
    setSelectedCastIds((prev) => reconcileSelectedCastIds(prev, validProjectCharIds));
  }, []);

  return {
    selectedCastIds,
    setSelectedCastIds,
    toggleCastId,
    syncWithRoster,
  };
}
