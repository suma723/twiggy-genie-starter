"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { AppHeader } from "./AppHeader";

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const isChat = pathname === "/";

  return (
    <div className={isChat ? "app-frame app-frame-chat" : "app-frame"}>
      <AppHeader />
      <main className={isChat ? "page-shell-chat" : "page-shell"}>
        {children}
      </main>
    </div>
  );
}
