import Link from "next/link";

const STEPS = [
  {
    number: "01",
    title: "Tell Genie what sounds good",
    body: "Ask naturally by typing or voice. Share a cuisine, craving, or the kind of meal you want.",
    icon: "✦",
  },
  {
    number: "02",
    title: "Get a thoughtful match",
    body: "Genie checks your diet, allergies, budget, and what is available in your city.",
    icon: "⌕",
  },
  {
    number: "03",
    title: "Review, then confirm",
    body: "See your cart and order preview first. Nothing is placed until you clearly say yes.",
    icon: "✓",
  },
];

function GeniePortalArt() {
  return (
    <div className="portal-art" aria-label="A glowing route carries a meal from your city through Genie to your table">
      <div className="portal-art-glow" />
      <div className="portal-city-label"><span className="portal-pin">⌖</span><span>Your city</span></div>
      <svg className="portal-route" viewBox="0 0 680 490" fill="none" aria-hidden="true">
        <path className="portal-route-halo" d="M83 390 C155 367 171 275 254 300 C328 322 339 205 416 220 C484 233 489 142 584 108" />
        <path className="portal-route-line" d="M83 390 C155 367 171 275 254 300 C328 322 339 205 416 220 C484 233 489 142 584 108" />
      </svg>
      <div className="portal-genie-marker"><span className="portal-genie-spark">✦</span><span>Genie</span></div>
      <div className="portal-ring portal-ring-back" />
      <div className="portal-ring portal-ring-front" />
      <div className="portal-core"><span>✧</span><small>YOUR MENU</small></div>
      <div className="portal-food portal-food-one" aria-hidden="true">🍜</div>
      <div className="portal-food portal-food-two" aria-hidden="true">🥗</div>
      <div className="portal-food portal-food-three" aria-hidden="true">🍛</div>
      <div className="portal-food portal-food-four" aria-hidden="true">🥟</div>
      <span className="portal-sparkle sparkle-one" aria-hidden="true">✦</span>
      <span className="portal-sparkle sparkle-two" aria-hidden="true">✧</span>
      <span className="portal-sparkle sparkle-three" aria-hidden="true">✦</span>
      <span className="portal-sparkle sparkle-four" aria-hidden="true">✧</span>
      <div className="portal-table-label"><span>At your table</span><span className="portal-table-icon">◒</span></div>
    </div>
  );
}

export function LandingPage() {
  return (
    <main className="landing-page">
      <section className="portal-hero" aria-labelledby="landing-title">
        <div className="portal-hero-copy">
          <span className="landing-pill"><span className="landing-pill-spark">✦</span> A little magic for mealtime</span>
          <h1 id="landing-title" className="landing-headline font-heading">
            Your next craving<br />is <span>one wish away.</span>
          </h1>
          <p className="landing-subhead">
            Tell Genie what you feel like eating. It finds a meal that fits your taste, diet, and allergies — then lets you review everything before ordering.
          </p>
          <div className="landing-cta-row">
            <Link href="/signup" className="btn btn-primary landing-cta">Try Genie <span aria-hidden="true">↗</span></Link>
            <Link href="/login" className="btn btn-outline landing-cta">Log in</Link>
          </div>
          <p className="landing-demo-note"><span aria-hidden="true">✦</span> Demo experience · Sample restaurants · No real payment</p>
        </div>
        <GeniePortalArt />
        <a className="landing-scroll-cue" href="#how-it-works"><span /> A little more about Genie</a>
      </section>

      <section className="landing-how" id="how-it-works" aria-labelledby="how-title">
        <div className="landing-section-heading">
          <span className="landing-section-kicker">GOOD FOOD, MADE SIMPLE</span>
          <h2 id="how-title" className="font-heading">From craving to confirmation.</h2>
          <p>Genie helps you find a meal and keeps you in control of the order.</p>
        </div>
        <div className="landing-steps">
          {STEPS.map((step) => (
            <article className="landing-step" key={step.number}>
              <div className="landing-step-top"><span className="landing-step-icon" aria-hidden="true">{step.icon}</span><span className="landing-step-number">{step.number}</span></div>
              <h3 className="font-heading">{step.title}</h3>
              <p>{step.body}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="landing-trust" aria-label="Genie ordering details">
        <div><span className="landing-trust-icon">✳</span><p><strong>Your food choices matter</strong><br />Set your diet and allergy preferences.</p></div>
        <div><span className="landing-trust-icon">◎</span><p><strong>You stay in control</strong><br />Review the cart before confirming.</p></div>
        <div><span className="landing-trust-icon">⌁</span><p><strong>Follow your order</strong><br />See updates as it moves along.</p></div>
      </section>

      <footer className="landing-footer">
        <div className="landing-footer-inner">
          <span className="landing-section-kicker">READY WHEN YOU ARE</span>
          <h2 className="font-heading landing-footer-title">What are you craving?</h2>
          <p className="landing-footer-note">Start a chat with Genie and find your next meal.</p>
          <Link href="/signup" className="btn btn-gold landing-cta">Meet Genie <span aria-hidden="true">↗</span></Link>
          <small className="landing-footer-disclaimer">Twiggy Genie is a demo app. No real food is dispatched and no real payment is processed.</small>
        </div>
      </footer>
    </main>
  );
}
