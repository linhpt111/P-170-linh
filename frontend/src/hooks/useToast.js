import { useCallback, useRef, useState } from "react";

export function useToast() {
  const [toast, setToast] = useState(null);
  const timerRef = useRef(null);

  // Stable identity: hooks list showToast as a dependency, and a new function
  // every render would re-run their effects in a loop.
  const showToast = useCallback((message, type = "info") => {
    setToast({ message, type });
    window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setToast(null), 4200);
  }, []);

  return { toast, showToast };
}
