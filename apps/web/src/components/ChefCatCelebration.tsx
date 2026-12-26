"use client";

import { useEffect } from "react";
import { shortOrderNumber } from "../lib/api";

interface ChefCatCelebrationProps {
  orderId: string;
  onDismiss: () => void;
}

const ANIMATION_DURATION_MS = 3900;

function BowlGraphic({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      width="56"
      height="50"
      viewBox="0 0 60 54"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <path
        d="M21 15C21 11 24 10 24 6"
        stroke="#ff6577"
        strokeWidth="2.6"
        strokeLinecap="round"
      />
      <path
        d="M31 14C31 9 34 8 34 4"
        stroke="#302365"
        strokeWidth="2.6"
        strokeLinecap="round"
      />
      <path
        d="M41 15C41 11 44 10 44 7"
        stroke="#ff6577"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      <path
        d="M8 24H52C52 38 43 46 30 46C17 46 8 38 8 24Z"
        fill="#302365"
        stroke="#21143a"
        strokeWidth="2.4"
      />
      <ellipse
        cx="30"
        cy="24"
        rx="21.5"
        ry="5.5"
        fill="#ffbd91"
        stroke="#21143a"
        strokeWidth="2.2"
      />
      <circle cx="22" cy="23.5" r="2.5" fill="#c62828" />
      <circle cx="32" cy="22.5" r="2.6" fill="#fff8ef" />
      <circle cx="39" cy="24" r="2.2" fill="#0f4d2e" />
      <path d="M19 46.5H41" stroke="#21143a" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

function ScooterCatGraphic() {
  return (
    <svg
      width="148"
      height="108"
      viewBox="0 0 156 112"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      {/* Exhaust puff */}
      <circle className="scooter-puff scooter-puff-1" cx="142" cy="84" r="6" fill="#d8c9ff" />
      <circle className="scooter-puff scooter-puff-2" cx="151" cy="78" r="4" fill="#ffbd91" />

      {/* Carried bowl appears right as the scooter reaches the standing bowl */}
      <g className="scooter-carried-bowl">
        <path d="M101 44C101 41 103 40 103 37" stroke="#ff6577" strokeWidth="2" strokeLinecap="round" />
        <path d="M109 43C109 39.5 111 38.5 111 35" stroke="#302365" strokeWidth="2" strokeLinecap="round" />
        <path d="M90 50H120C120 59.5 114 65 105 65C96 65 90 59.5 90 50Z" fill="#302365" stroke="#21143a" strokeWidth="2" />
        <ellipse cx="105" cy="50" rx="14.5" ry="3.6" fill="#ffbd91" stroke="#21143a" strokeWidth="1.7" />
        <circle cx="101" cy="49.5" r="1.7" fill="#c62828" />
        <circle cx="110" cy="49.5" r="1.7" fill="#fff8ef" />
      </g>

      {/* Rear delivery tray/rack */}
      <path d="M88 66H122" stroke="#21143a" strokeWidth="3.5" strokeLinecap="round" />
      <path d="M104 66L108 77" stroke="#21143a" strokeWidth="3" strokeLinecap="round" />

      {/* Cute Cat Rider (facing left toward direction of travel) */}
      <g className="scooter-cat-body">
        {/* Tail */}
        <path d="M81 56C90 52 94 43 87 38" stroke="#ffbd91" strokeWidth="4.6" strokeLinecap="round" />
        {/* Torso & apron */}
        <ellipse cx="69" cy="54" rx="14" ry="15" fill="#ffbd91" stroke="#21143a" strokeWidth="2.4" />
        <path d="M58 51H74V66H60C57 61 56 56 58 51Z" fill="#fff8ef" stroke="#21143a" strokeWidth="1.8" />
        {/* Paw gripping handlebar */}
        <path d="M57 50L44 48" stroke="#ffbd91" strokeWidth="6" strokeLinecap="round" />
        <circle cx="43" cy="48" r="4" fill="#fff8ef" stroke="#21143a" strokeWidth="1.8" />
        {/* Head */}
        <circle cx="64" cy="31" r="13" fill="#ffbd91" stroke="#21143a" strokeWidth="2.4" />
        {/* Ears */}
        <path d="M54 22L52 12L60 19Z" fill="#ffbd91" stroke="#21143a" strokeWidth="2" strokeLinejoin="round" />
        <path d="M68 19L76 12L74 23Z" fill="#ffbd91" stroke="#21143a" strokeWidth="2" strokeLinejoin="round" />
        {/* Chef hat */}
        <path d="M54 19C52 13 55 9 60 10C62 6 69 6 71 10C75 9 77 14 74 19Z" fill="#fff8ef" stroke="#21143a" strokeWidth="1.8" strokeLinejoin="round" />
        <rect x="55" y="17" width="18" height="5" rx="2" fill="#fff8ef" stroke="#21143a" strokeWidth="1.8" />
        {/* Eyes, nose, smile, whiskers */}
        <circle cx="58" cy="31" r="1.9" fill="#21143a" />
        <circle cx="66" cy="31" r="1.9" fill="#21143a" />
        <circle cx="60" cy="35" r="1.6" fill="#ff6577" />
        <path d="M55 36.5C57.5 39 62 39 64.5 36.5" stroke="#21143a" strokeWidth="1.5" strokeLinecap="round" />
        <path d="M47 33H53M47 36H53" stroke="#21143a" strokeWidth="1.3" strokeLinecap="round" />
        {/* Scarf flapping behind */}
        <path d="M72 42C80 42 87 40 93 45" stroke="#ff6577" strokeWidth="4.2" strokeLinecap="round" />
      </g>

      {/* Scooter body (coral + indigo) */}
      <path
        d="M36 52L42 84H114C118 75 112 66 100 66H76C72 66 69 78 62 78H50L44 50"
        fill="#ff6577"
        stroke="#21143a"
        strokeWidth="2.6"
        strokeLinejoin="round"
      />
      {/* Seat */}
      <rect x="61" y="61" width="24" height="7" rx="3.5" fill="#302365" stroke="#21143a" strokeWidth="2" />
      {/* Handlebar stem & headlight */}
      <path d="M36 44L44 52" stroke="#21143a" strokeWidth="3.5" strokeLinecap="round" />
      <path d="M32 45L45 45" stroke="#302365" strokeWidth="4.5" strokeLinecap="round" />
      <circle cx="32" cy="54" r="5" fill="#fff8ef" stroke="#21143a" strokeWidth="2" />
      {/* Front & rear spinning wheels */}
      <g className="scooter-wheel">
        <circle cx="42" cy="88" r="14" fill="#302365" stroke="#21143a" strokeWidth="2.6" />
        <circle cx="42" cy="88" r="6" fill="#d8c9ff" stroke="#21143a" strokeWidth="2" />
      </g>
      <g className="scooter-wheel">
        <circle cx="112" cy="88" r="14" fill="#302365" stroke="#21143a" strokeWidth="2.6" />
        <circle cx="112" cy="88" r="6" fill="#d8c9ff" stroke="#21143a" strokeWidth="2" />
      </g>
      {/* Front fender */}
      <path d="M27 82C30 73 42 69 51 74" stroke="#21143a" strokeWidth="2.6" strokeLinecap="round" />
    </svg>
  );
}

/**
 * Non-blocking order-placed celebration:
 * A steaming bowl pops up at center, a cat on a scooter rides in from the right,
 * picks up the bowl, carries it on the rear rack, and exits to the left (~3.8s).
 * Never blocks clicks (pointer-events: none) and respects prefers-reduced-motion.
 */
export function ChefCatCelebration({
  orderId,
  onDismiss,
}: ChefCatCelebrationProps) {
  useEffect(() => {
    const timer = window.setTimeout(() => onDismiss(), ANIMATION_DURATION_MS);
    return () => window.clearTimeout(timer);
  }, [orderId, onDismiss]);

  return (
    <div
      className="scooter-celebration-overlay"
      role="status"
      aria-live="polite"
      aria-atomic="true"
    >
      <div className="scooter-stage">
        <div className="scooter-standing-bowl" aria-hidden="true">
          <BowlGraphic />
        </div>
        <div className="scooter-rider-track" aria-hidden="true">
          <ScooterCatGraphic />
        </div>
      </div>

      <div className="scooter-order-toast">
        <strong className="font-heading">
          Order {shortOrderNumber(orderId)} placed!
        </strong>{" "}
        <span>Genie&apos;s cat is on the way.</span>
      </div>
    </div>
  );
}
