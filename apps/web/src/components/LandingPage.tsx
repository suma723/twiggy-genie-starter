"use client";

import Link from "next/link";

const STEPS = [
  {
    number: "01",
    title: "Tell us what you want",
    body: "Say what you are craving, or describe the meal you have in mind.",
    icon: "✦",
  },
  {
    number: "02",
    title: "Genie finds a safe match",
    body: "Your diet and allergy preferences help Genie find a suitable dish.",
    icon: "⌕",
  },
  {
    number: "03",
    title: "Review and confirm",
    body: "Check your cart and order preview. Confirm before anything is placed.",
    icon: "✓",
  },
];

function GeniePortalArt() {
  return (
    <div
      className="portal-art"
      aria-label="Your city, Genie, then your table"
    >
      <div className="portal-art-glow" />
      <div className="portal-city-label">
        <span className="portal-pin" aria-hidden="true">⌖</span>
        <span>Your City</span>
      </div>
      <svg className="portal-route" viewBox="0 0 680 530" preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <path
            id="portal-route-curve"
            d="M61 27 C150 48 122 117 190 164 C258 212 306 159 360 238 C415 313 490 297 510 360 C530 424 578 429 626 450"
          />
        </defs>
        <use className="portal-route-trail" href="#portal-route-curve" />
        <text className="portal-route-word">
          <textPath href="#portal-route-curve" startOffset="8%">
            Genie
            <animate
              attributeName="startOffset"
              from="8%"
              to="88%"
              dur="4.5s"
              repeatCount="indefinite"
            />
          </textPath>
        </text>
      </svg>
      <div className="portal-ring portal-ring-back" />
      <div className="portal-ring portal-ring-front" />
      <div className="portal-core">
        <span>✧</span>
        <small>YOUR MENU</small>
      </div>
      <div className="portal-food portal-food-one" aria-hidden="true">🍜</div>
      <div className="portal-food portal-food-two" aria-hidden="true">🥗</div>
      <div className="portal-food portal-food-three" aria-hidden="true">🍛</div>
      <div className="portal-food portal-food-four" aria-hidden="true">🥟</div>
      <span className="portal-sparkle sparkle-one" aria-hidden="true">✦</span>
      <span className="portal-sparkle sparkle-two" aria-hidden="true">✧</span>
      <span className="portal-sparkle sparkle-three" aria-hidden="true">✦</span>
      <span className="portal-sparkle sparkle-four" aria-hidden="true">✧</span>
      <div className="portal-table-destination">
        <span className="portal-table-icon" aria-hidden="true">
          <svg viewBox="0 0 64 64" fill="none">
            <path d="M11 24h42M15 29h34M19 31v17M45 31v17M24 24l-3-7m19 7 3-7" />
            <path d="M15 48h34" />
          </svg>
        </span>
        <span>Table</span>
      </div>
    </div>
  );
}

export function LandingPage() {
  return (
    <main className="landing-page">
      <section className="portal-hero" aria-labelledby="landing-title">
        <div className="portal-hero-copy">
          <span className="landing-pill">
            <span className="landing-pill-spark" aria-hidden="true">✦</span>
            A little magic for mealtime
          </span>
          <h1 id="landing-title" className="landing-headline font-heading">
            Craving something?<br />Tell <span>Genie.</span>
          </h1>
          <p className="landing-subhead">
            Tell Genie what you want. Find a meal that fits your taste and food
            preferences, then review your cart before you confirm.
          </p>
          <div className="landing-cta-row">
            <Link href="/signup" className="btn btn-primary landing-cta">
              Sign up <span aria-hidden="true">↗</span>
            </Link>
            <Link href="/login" className="btn btn-outline landing-cta">
              Log in
            </Link>
          </div>
          <p className="landing-demo-note">
            <span aria-hidden="true">✦</span> Demo experience · Sample restaurants · No real payment
          </p>
        </div>
        <GeniePortalArt />
        <a className="landing-scroll-cue" href="#how-it-works">
          <span aria-hidden="true" /> How it works
        </a>
      </section>

      <section
        className="landing-how is-revealed"
        id="how-it-works"
        aria-labelledby="how-title"
      >
        <div className="landing-section-heading">
          <span className="landing-section-kicker">HOW IT WORKS</span>
          <h2 id="how-title" className="font-heading">From craving to confirmation.</h2>
          <p>Tell us what you want → Genie finds a safe match → review your cart and confirm.</p>
        </div>
        <div className="landing-steps">
          {STEPS.map((step) => (
            <article className="landing-step" key={step.number}>
              <div className="landing-step-top">
                <span className="landing-step-icon" aria-hidden="true">{step.icon}</span>
                <span className="landing-step-number">{step.number}</span>
              </div>
              <h3 className="font-heading">{step.title}</h3>
              <p>{step.body}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="landing-discover" aria-label="Explore food and order safely">
        <article className="landing-feature-card explore-card">
          <span className="landing-section-kicker">EXPLORE FOOD</span>
          <h2 className="font-heading">Find a bite that fits your mood.</h2>
          <p>Browse dishes by cuisine, spice, diet, and budget.</p>
          <div className="landing-filter-pills" aria-label="Food filters">
            <span>🍜 Cuisine</span><span>🌶 Spice</span><span>🌿 Diet</span><span>◉ Budget</span>
          </div>
        </article>
        <article className="landing-feature-card safety-card">
          <span className="landing-section-kicker">SAFETY FIRST</span>
          <h2 className="font-heading">Your choices stay in the loop.</h2>
          <p>Use allergy and dietary filters. Review your cart before your order is placed.</p>
          <div className="landing-safety-stamp"><span aria-hidden="true">✓</span> Review before ordering</div>
        </article>
      </section>

      <section className="landing-live" aria-label="Live order tracking">
        <div className="landing-live-copy">
          <span className="landing-section-kicker">LIVE ORDERS</span>
          <h2 className="font-heading">See each order’s progress.</h2>
          <p>Follow your order as it moves from the kitchen toward your table.</p>
        </div>
        <div className="landing-live-track" aria-hidden="true">
          <span className="live-track-step is-done"><i>✓</i><small>Placed</small></span>
          <span className="live-track-line" />
          <span className="live-track-step is-done"><i>✓</i><small>Cooking</small></span>
          <span className="live-track-line" />
          <span className="live-track-step is-current"><i>✦</i><small>On the way</small></span>
          <span className="live-track-line" />
          <span className="live-track-step"><i>⌂</i><small>At your door</small></span>
        </div>
      </section>

      <footer className="landing-footer">
        <div className="landing-footer-inner">
          <span className="landing-section-kicker">READY WHEN YOU ARE</span>
          <h2 className="font-heading landing-footer-title">Craving something? Tell Genie.</h2>
          <p className="landing-footer-note">Start a chat and find your next meal.</p>
          <div className="landing-cta-row">
            <Link href="/signup" className="btn btn-gold landing-cta">Sign up</Link>
            <Link href="/login" className="btn btn-footer-outline landing-cta">Log in</Link>
          </div>
          <small className="landing-footer-disclaimer">
            Twiggy Genie is a demo app. No real food is dispatched and no real payment is processed.
          </small>
        </div>
      </footer>
    </main>
  );
}
