"use client";

import { SessionProvider } from "next-auth/react";
import { ThemeProvider } from "next-themes";
import { MotionConfig } from "framer-motion";
import { GlobalAudioProvider } from "@/context/GlobalAudioContext";

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <SessionProvider>
      <ThemeProvider
        attribute="class"
        defaultTheme="light"
        storageKey="lumina_theme"
        enableSystem={false}
        disableTransitionOnChange
      >
        <MotionConfig reducedMotion="user">
          <GlobalAudioProvider>{children}</GlobalAudioProvider>
        </MotionConfig>
      </ThemeProvider>
    </SessionProvider>
  );
}
