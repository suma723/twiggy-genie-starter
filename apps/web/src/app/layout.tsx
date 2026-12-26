import type { Metadata } from "next";
import { Baloo_2, Mukta } from "next/font/google";
import type { ReactNode } from "react";
import { AppShell } from "../components/AppShell";
import { SessionProvider } from "../lib/session";
import "./globals.css";

const mukta = Mukta({
  subsets: ["latin"],
  variable: "--font-mukta",
  weight: ["400", "500", "600", "700"],
});

const baloo2 = Baloo_2({
  subsets: ["latin"],
  variable: "--font-baloo-2",
  weight: ["500", "600", "700", "800"],
});

export const metadata: Metadata = {
  title: "Twiggy Genie — Say it. Genie brings it.",
  description:
    "Demo food ordering app with chat and voice ordering in English, Hinglish, and Tenglish, strict allergy and diet guardrails, and explicit confirmation.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${mukta.variable} ${baloo2.variable}`}>
      <body>
        <SessionProvider>
          <AppShell>{children}</AppShell>
        </SessionProvider>
      </body>
    </html>
  );
}
