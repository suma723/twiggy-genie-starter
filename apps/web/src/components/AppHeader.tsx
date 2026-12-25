"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useSession } from "../lib/session";

export function AppHeader() {
  const pathname = usePathname();
  const router = useRouter();
  const { token, theme, toggleTheme, logout } = useSession();

  async function handleLogout() {
    await logout();
    router.push("/login");
  }

  return (
    <header className="app-header">
      <div className="header-inner">
        <Link href="/" className="brand font-heading">
          <span className="brand-dot" aria-hidden="true">
            T
          </span>
          Twiggy Genie
        </Link>

        <nav className="nav-links" aria-label="Main navigation">
          {token ? (
            <>
              <Link
                href="/"
                className={`nav-link ${pathname === "/" ? "active" : ""}`}
              >
                Chat
              </Link>
              <Link
                href="/orders"
                className={`nav-link ${pathname === "/orders" ? "active" : ""}`}
              >
                Orders
              </Link>
              <Link
                href="/profile"
                className={`nav-link ${pathname === "/profile" ? "active" : ""}`}
              >
                Profile
              </Link>
            </>
          ) : (
            <>
              <Link
                href="/login"
                className={`nav-link ${pathname === "/login" ? "active" : ""}`}
              >
                Log in
              </Link>
              <Link
                href="/signup"
                className={`nav-link ${pathname === "/signup" ? "active" : ""}`}
              >
                Sign up
              </Link>
            </>
          )}

          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={toggleTheme}
            aria-label="Toggle light and dark theme"
          >
            {theme === "light" ? "Dark" : "Light"}
          </button>

          {token && (
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={handleLogout}
            >
              Log out
            </button>
          )}
        </nav>
      </div>
    </header>
  );
}
