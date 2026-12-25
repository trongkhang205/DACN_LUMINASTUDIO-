"use client";

import React from "react";
import { usePathname } from "next/navigation";
import { motion, useReducedMotion } from "motion/react";

export function PageTransitionShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const prefersReduced = useReducedMotion();

  // Tránh remount quá gắt khi chuyển chương đọc hoặc trong admin/studio
  // Lưu ý: Không đổi cấu trúc cây DOM dựa theo useReducedMotion() vì SSR luôn trả null/false → tránh React #418 hydration mismatch
  if (pathname.startsWith("/read/") || pathname.startsWith("/studio")) {
    return <>{children}</>;
  }

  return (
    <motion.div
      key={pathname}
      initial={prefersReduced ? false : { opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={prefersReduced ? { duration: 0 } : { duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
      className="flex-1 flex flex-col"
    >
      {children}
    </motion.div>
  );
}
