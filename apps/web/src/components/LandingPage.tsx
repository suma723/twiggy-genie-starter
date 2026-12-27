"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

const STEPS = [
  { number: "01", title: "Tell us what you want", body: "Say what you are craving, or describe the meal you have in mind.", icon: "✦" },
  { number: "02", title: "Genie finds a safe match", body: "Your diet and allergy preferences help Genie find a suitable dish.", icon: "⌕" },
  { number: "03", title: "Review and confirm", body: "Check your cart and order preview. Confirm before anything is placed.", icon: "✓" },
];

const TIMELINE_STEPS = ["Placed", "Cooking", "On the way", "At your door"];

function GeniePortalArt() {
  return (
    <div className="portal-art landing-intro landing-intro-5" aria-label="Your city, Genie, then your table">
      <div className="portal-art-glow" />
      <div className="portal-city-label"><span className="portal-pin" aria-hidden="true">⌖</span><span>Your City</span></div>
      <svg className="portal-route" viewBox="0 0 680 530" preserveAspectRatio="none" aria-hidden="true">
        <defs><path id="portal-route-curve" d="M61 27 C150 48 122 117 190 164 C258 212 306 159 360 238 C415 313 490 297 510 360 C530 424 578 429 626 450" /></defs>
        <use className="portal-route-trail" href="#portal-route-curve" />
        <text className="portal-route-word"><textPath href="#portal-route-curve" startOffset="8%">Genie<animate attributeName="startOffset" from="8%" to="88%" dur="4.5s" repeatCount="indefinite" /></textPath></text>
      </svg>
      <div className="portal-ring portal-ring-back" /><div className="portal-ring portal-ring-front" />
      <div className="portal-core"><span>✧</span><small>YOUR MENU</small></div>
      <div className="portal-food portal-food-one" aria-hidden="true">🍜</div><div className="portal-food portal-food-two" aria-hidden="true">🥗</div>
      <div className="portal-food portal-food-three" aria-hidden="true">🍛</div><div className="portal-food portal-food-four" aria-hidden="true">🥟</div>
      <span className="portal-sparkle sparkle-one" aria-hidden="true">✦</span><span className="portal-sparkle sparkle-two" aria-hidden="true">✧</span>
      <span className="portal-sparkle sparkle-three" aria-hidden="true">✦</span><span className="portal-sparkle sparkle-four" aria-hidden="true">✧</span>
      <div className="portal-table-destination"><span className="portal-table-icon" aria-hidden="true"><svg viewBox="0 0 64 64" fill="none"><path d="M11 24h42M15 29h34M19 31v17M45 31v17M24 24l-3-7m19 7 3-7" /><path d="M15 48h34" /></svg></span><span>Table</span></div>
    </div>
  );
}

export function LandingPage() {
  const [revealed, setRevealed] = useState<Set<string>>(() => new Set());
  const [observerActive, setObserverActive] = useState(false);
  const [activeTimelineStep, setActiveTimelineStep] = useState(-1);
  const timelineStarted = useRef(false);

  useEffect(() => {
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const items = Array.from(document.querySelectorAll<HTMLElement>("[data-reveal-id]"));
    const ids = items.map((item) => item.dataset.revealId).filter((id): id is string => Boolean(id));
    if (reduceMotion || !("IntersectionObserver" in window)) {
      setRevealed(new Set(ids));
      setActiveTimelineStep(TIMELINE_STEPS.length - 1);
      timelineStarted.current = true;
      return;
    }

    const visibleNow = items.filter((item) => {
      const rect = item.getBoundingClientRect();
      // Anything already above the viewport is treated as revealed on refresh.
      return rect.top < window.innerHeight;
    });
    setRevealed(new Set(visibleNow.map((item) => item.dataset.revealId).filter((id): id is string => Boolean(id))));
    setObserverActive(true);
    const timelineVisible = visibleNow.some((item) => item.dataset.revealId === "order-timeline");
    if (timelineVisible) {
      timelineStarted.current = true;
      setActiveTimelineStep(0);
    }

    const observer = new IntersectionObserver((entries) => {
      const newlyVisible: string[] = [];
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const id = (entry.target as HTMLElement).dataset.revealId;
        if (id) newlyVisible.push(id);
        if (id === "order-timeline" && !timelineStarted.current) {
          timelineStarted.current = true;
          setActiveTimelineStep(0);
        }
        observer.unobserve(entry.target);
      }
      if (newlyVisible.length) setRevealed((current) => new Set([...current, ...newlyVisible]));
    }, { threshold: 0.12, rootMargin: "0px 0px -4% 0px" });

    for (const item of items) {
      if (!visibleNow.includes(item)) observer.observe(item);
    }
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (activeTimelineStep < 0 || activeTimelineStep >= TIMELINE_STEPS.length - 1) return;
    const timeout = window.setTimeout(() => setActiveTimelineStep((step) => Math.min(step + 1, TIMELINE_STEPS.length - 1)), 800);
    return () => window.clearTimeout(timeout);
  }, [activeTimelineStep]);

  const revealClass = (id: string) => `landing-reveal ${!observerActive || revealed.has(id) ? "is-visible" : "is-waiting"}`;

  return (
    <main className="landing-page">
      <section className="portal-hero" aria-labelledby="landing-title">
        <div className="portal-hero-copy">
          <span className="landing-pill landing-intro landing-intro-1"><span className="landing-pill-spark" aria-hidden="true">✦</span>A little magic for mealtime</span>
          <h1 id="landing-title" className="landing-headline font-heading landing-intro landing-intro-2">Craving something?<br />Tell <span>Genie.</span></h1>
          <p className="landing-subhead landing-intro landing-intro-3">Tell Genie what you want. Find a meal that fits your taste and food preferences, then review your cart before you confirm.</p>
          <div className="landing-cta-row landing-intro landing-intro-4">
            <Link href="/signup" className="btn btn-primary landing-cta">Sign up <span aria-hidden="true">↗</span></Link>
            <Link href="/login" className="btn btn-outline landing-cta">Log in</Link>
          </div>
          <p className="landing-demo-note landing-intro landing-intro-6"><span aria-hidden="true">✦</span> Demo experience · Sample restaurants · No real payment</p>
        </div>
        <GeniePortalArt />
        <a className="landing-scroll-cue" href="#how-it-works"><span aria-hidden="true" />How it works</a>
      </section>

      <section className="landing-how" id="how-it-works" aria-labelledby="how-title">
        <div className={revealClass("how-heading")} data-reveal-id="how-heading">
          <div className="landing-section-heading"><span className="landing-section-kicker">HOW IT WORKS</span><h2 id="how-title" className="font-heading">From craving to confirmation.</h2><p>Tell us what you want → Genie finds a safe match → review your cart and confirm.</p></div>
        </div>
        <div className="landing-steps">
          {STEPS.map((step, index) => {
            const id = `how-step-${index + 1}`;
            return <article className={`landing-step ${revealClass(id)}`} data-reveal-id={id} data-reveal-delay={index} key={step.number}>
              <div className="landing-step-top"><span className="landing-step-icon" aria-hidden="true">{step.icon}</span><span className="landing-step-number">{step.number}</span></div>
              <h3 className="font-heading">{step.title}</h3><p>{step.body}</p>
            </article>;
          })}
        </div>
      </section>

      <section className="landing-discover" aria-label="Explore food and order safely">
        <article className={`landing-feature-card explore-card ${revealClass("explore-card")}`} data-reveal-id="explore-card" data-reveal-delay="0">
          <span className="landing-section-kicker">EXPLORE FOOD</span><h2 className="font-heading">Find a bite that fits your mood.</h2><p>Browse dishes by cuisine, spice, diet, and budget.</p>
          <div className="landing-filter-pills" aria-label="Food filters"><span>🍜 Cuisine</span><span>🌶 Spice</span><span>🌿 Diet</span><span>◉ Budget</span></div>
        </article>
        <article className={`landing-feature-card safety-card ${revealClass("safety-card")}`} data-reveal-id="safety-card" data-reveal-delay="1">
          <span className="landing-section-kicker">SAFETY FIRST</span><h2 className="font-heading">Your choices stay in the loop.</h2><p>Use allergy and dietary filters. Review your cart before your order is placed.</p>
          <div className="landing-safety-stamp"><span aria-hidden="true">✓</span>Review before ordering</div>
        </article>
      </section>

      <section className="landing-live" aria-label="Live order tracking">
        <div className={`landing-live-copy ${revealClass("live-copy")}`} data-reveal-id="live-copy"><span className="landing-section-kicker">LIVE ORDERS</span><h2 className="font-heading">See each order’s progress.</h2><p>Follow your order as it moves from the kitchen toward your table.</p></div>
        <div className={`landing-live-track ${revealClass("order-timeline")}`} data-reveal-id="order-timeline" aria-label="Order journey: Placed, Cooking, On the way, At your door">
          {TIMELINE_STEPS.map((label, index) => <span className={`live-track-step ${index <= activeTimelineStep ? "is-done" : ""} ${index === activeTimelineStep ? "is-current" : ""}`} key={label}>
            <i aria-hidden="true">{index <= activeTimelineStep ? "✓" : ""}</i><small>{label}</small>
            {index < TIMELINE_STEPS.length - 1 && <span className={`live-track-line ${activeTimelineStep > index ? "is-filled" : ""}`} aria-hidden="true" />}
          </span>)}
        </div>
      </section>

      <footer className="landing-footer">
        <div className={`landing-footer-inner ${revealClass("footer-content")}`} data-reveal-id="footer-content"><span className="landing-section-kicker">READY WHEN YOU ARE</span><h2 className="font-heading landing-footer-title">A little magic, made for your meal.</h2><p className="landing-footer-note">Pick what sounds good. Genie will help with the rest.</p>
          <div className="landing-cta-row"><Link href="/signup" className="btn btn-gold landing-cta">Sign up</Link><Link href="/login" className="btn btn-footer-outline landing-cta">Log in</Link></div>
          <small className="landing-footer-disclaimer">Twiggy Genie is a demo app. No real food is dispatched and no real payment is processed.</small>
        </div>
      </footer>
    </main>
  );
}
