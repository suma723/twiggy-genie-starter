import type { Metadata } from "next";
import { Inter, Poppins } from "next/font/google";
import type { ReactNode } from "react";
import { AppHeader } from "../components/AppHeader";
import { SessionProvider } from "../lib/session";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  weight: ["400", "500", "600", "700"],
});

const poppins = Poppins({
  subsets: ["latin"],
  variable: "--font-poppins",
  weight: ["600", "700"],
});

export const metadata: Metadata = {
  title: "Twiggy Genie",
  description: "Order food safely from Twiggy Genie or any MCP AI assistant.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} ${poppins.variable}`}>
      <body>
        <SessionProvider>
          <AppHeader />
          <main className="page-shell">{children}</main>
        </SessionProvider>
      </body>
    </html>
  );
}
