"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { TiffinFallbackSvg } from "./TiffinFallbackSvg";

const TiffinCanvas = dynamic(
  () => import("./TiffinCanvas").then((mod) => mod.TiffinCanvas),
  {
    ssr: false,
    loading: () => <TiffinFallbackSvg progress={0} />,
  },
);

const STAGES = [
  {
    tier: "Tier 1 · Biryani",
    eyebrow: "Order by chat or voice",
    title: "Speak naturally in English, Hinglish, or Tenglish.",
    body: "Tell Genie what you are craving — typed or by mic. It understands everyday phrases, searches open restaurants in your city, and asks one quick clarifying question whenever a request is vague.",
    samples: [
      "Something spicy under ₹300",
      "Koi acchi biryani dikhao, no peanuts",
      "Quick dinner recommend cheyyi",
    ],
    accent: "green",
  },
  {
    tier: "Tier 2 · Dosa",
    eyebrow: "Allergy & diet safety",
    title: "Safety enforced in code, not just prompts.",
    body: "Set Veg, Egg, Non-veg, or Jain-only rules alongside allergens, dislikes, and a meal budget. Every search, menu, cart add, preview, and order placement re-checks those rules server-side and fails closed.",
    samples: [
      "No peanuts, sesame, or shellfish slip-ups",
      "Jain-only hides Veg, Egg, and Non-veg",
      "Dish dislikes stay filtered out automatically",
    ],
    accent: "red",
  },
  {
    tier: "Tier 3 · Rasmalai",
    eyebrow: "Explicit confirmation",
    title: 'Nothing is ordered without your "yes".',
    body: "Genie cannot place orders on its own. You always inspect a live order preview first, then confirm with a clear yes — typed, spoken, or by button. Orders above ₹2,000 require a second confirmation.",
    samples: [
      "Live cart panel updates beside the chat",
      "Over-budget totals are clearly flagged",
      "Short #XXXXXXXX order numbers only",
    ],
    accent: "gold",
  },
  {
    tier: "Full Stack · Delivered",
    eyebrow: "Live tracking & your usual",
    title: "Real-time updates and one-tap safe reorders.",
    body: "Watch each order move across a 5-step progress bar streamed live into chat. Reorder past favourites with fresh price and safety checks, or grab a weather-aware dish pick when you open chat.",
    samples: [
      "5-step live order tracking via SSE",
      "Pin your delivery spot on the map for ETA",
      "“Your usual” waits with a fresh preview",
    ],
    accent: "green",
  },
] as const;

function getActiveStageIndex(progress: number): number {
  if (progress < 0.28) return 0;
  if (progress < 0.54) return 1;
  if (progress < 0.8) return 2;
  return 3;
}

export function LandingPage() {
  const storyRef = useRef<HTMLElement | null>(null);
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    let ticking = false;

    const updateProgress = () => {
      ticking = false;
      const el = storyRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const scrollable = Math.max(rect.height - window.innerHeight * 0.9, 1);
      const raw = -rect.top / scrollable;
      setProgress(Math.max(0, Math.min(1, raw)));
    };

    const onScroll = () => {
      if (!ticking) {
        ticking = true;
        window.requestAnimationFrame(updateProgress);
      }
    };

    updateProgress();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, []);

  const activeIndex = getActiveStageIndex(progress);
  const activeTierLabel =
    progress < 0.14 ? "Sealed steel tiffin" : STAGES[activeIndex]?.tier;

  return (
    <div className="landing-page">
      {/* Unified above-the-fold Hero + Scroll-linked 3D Tiffin Story */}
      <section ref={storyRef} className="landing-story" aria-label="Twiggy Genie showcase">
        <div className="landing-story-grid">
          <div className="landing-copy-column">
            {/* Hero — visible immediately, never behind a loading screen */}
            <div className="landing-hero-copy">
              <span className="landing-pill">
                Demo app · No real payment is processed
              </span>
              <h1 className="landing-headline font-heading">
                Say it. Genie brings it.
              </h1>
              <p className="landing-subhead">
                Your steel-tiffin food assistant for chat and voice ordering in
                English, Hinglish, and Tenglish — with strict allergy and diet
                guardrails and nothing ordered without your yes.
              </p>
              <div className="landing-cta-row">
                <Link href="/signup" className="btn btn-primary landing-cta">
                  Sign up
                </Link>
                <Link href="/login" className="btn btn-outline landing-cta">
                  Log in
                </Link>
              </div>
              <p className="landing-scroll-hint muted">
                Scroll to open the tiffin tiers ↓
              </p>
            </div>

            {/* 4 scroll-linked feature chapters */}
            <div className="landing-chapters">
              {STAGES.map((stage, idx) => {
                const isActive = progress >= 0.1 && idx === activeIndex;
                return (
                  <article
                    key={stage.tier}
                    className={`landing-chapter ${isActive ? "is-active" : ""} accent-${stage.accent}`}
                  >
                    <span className="landing-chapter-eyebrow">
                      {stage.tier} · {stage.eyebrow}
                    </span>
                    <h2 className="landing-chapter-title font-heading">
                      {stage.title}
                    </h2>
                    <p className="landing-chapter-body">{stage.body}</p>
                    <ul className="landing-sample-list">
                      {stage.samples.map((sample) => (
                        <li key={sample}>{sample}</li>
                      ))}
                    </ul>
                  </article>
                );
              })}
            </div>
          </div>

          {/* Sticky 3D Steel Tiffin Stage */}
          <div className="landing-stage-column">
            <div className="landing-stage-sticky">
              <div className="landing-stage-card">
                <div className="landing-stage-meta">
                  <span className="landing-tier-badge">{activeTierLabel}</span>
                  <span className="landing-progress-text">
                    {Math.round(progress * 100)}% open
                  </span>
                </div>
                <div className="landing-canvas-frame">
                  <TiffinCanvas progress={progress} />
                </div>
                <div className="landing-tier-pills" aria-hidden="true">
                  <span className={`tier-dot-pill ${progress >= 0.14 ? "lit green" : ""}`}>
                    Biryani
                  </span>
                  <span className={`tier-dot-pill ${progress >= 0.42 ? "lit red" : ""}`}>
                    Dosa
                  </span>
                  <span className={`tier-dot-pill ${progress >= 0.68 ? "lit gold" : ""}`}>
                    Rasmalai
                  </span>
                </div>
                <div className="landing-progress-bar" aria-hidden="true">
                  <div
                    className="landing-progress-fill"
                    style={{ width: `${Math.max(6, progress * 100)}%` }}
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Closing CTA + explicit demo disclaimer */}
      <footer className="landing-footer">
        <div className="landing-footer-inner">
          <h2 className="font-heading landing-footer-title">
            Ready to open your first tiffin?
          </h2>
          <p className="landing-footer-note">
            Twiggy Genie is a demo application with sample restaurants and
            dishes. No real payment is processed and no real food is dispatched.
          </p>
          <div className="landing-cta-row">
            <Link href="/signup" className="btn btn-gold landing-cta">
              Sign up free
            </Link>
            <Link href="/login" className="btn btn-footer-outline landing-cta">
              Log in
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
