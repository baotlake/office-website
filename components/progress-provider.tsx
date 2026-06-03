import { useRouterState } from "@tanstack/react-router";
import { PropsWithChildren, useEffect, useState } from "react";

export function ProgressProvider({ children }: PropsWithChildren) {
  const isPending = useRouterState({
    select: (state) => state.status === "pending",
  });
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (isPending) {
      setVisible(true);
      return;
    }
    const timeout = window.setTimeout(() => setVisible(false), 180);
    return () => window.clearTimeout(timeout);
  }, [isPending]);

  return (
    <>
      <div
        aria-hidden="true"
        className="pointer-events-none fixed top-0 left-0 z-[100] h-1 w-full origin-left bg-primary shadow-[0_0_16px_rgba(255,89,0,0.5)] transition-transform duration-300"
        style={{
          opacity: visible ? 1 : 0,
          transform: visible ? "scaleX(0.82)" : "scaleX(0)",
        }}
      />
      {children}
    </>
  );
}
