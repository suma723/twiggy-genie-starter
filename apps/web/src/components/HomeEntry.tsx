"use client";

import { useSession } from "../lib/session";
import { GenieChat } from "./GenieChat";
import { LandingPage } from "./LandingPage";

/**
 * Shows the public 3D landing page immediately for logged-out visitors
 * (never a blank loading screen) and the full-screen Genie chat once logged in.
 */
export function HomeEntry() {
  const { ready, token } = useSession();

  if (ready && token) {
    return <GenieChat />;
  }

  return <LandingPage />;
}
