"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { useSession } from "../lib/session";
import { AppHeader } from "./AppHeader";

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { ready, token } = useSession();

  const isHome = pathname === "/";
  const isChat = isHome && ready && Boolean(token);
  const isLanding = isHome && !isChat;

  const frameClass = isChat
    ? "app-frame app-frame-chat"
    : isLanding
      ? "app-frame app-frame-landing"
      : "app-frame";
  const mainClass = isChat
    ? "page-shell-chat"
    : isLanding
      ? "page-shell-landing"
      : "page-shell";

  return (
    <div className={frameClass}>
      <AppHeader />
      <main className={mainClass}>{children}</main>
    </div>
  );
}
