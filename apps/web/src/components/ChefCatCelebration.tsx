"use client";

import { useEffect } from "react";
import { shortOrderNumber } from "../lib/api";

interface ChefCatCelebrationProps {
  orderId: string;
  onDismiss: () => void;
}

/**
 * Original cute chef-cat-carrying-a-bowl celebration shown right after an order is placed.
 * Respects prefers-reduced-motion automatically via CSS.
 */
export function ChefCatCelebration({
  orderId,
  onDismiss,
}: ChefCatCelebrationProps) {
  useEffect(() => {
    const timer = window.setTimeout(() => onDismiss(), 8500);
    return () => window.clearTimeout(timer);
  }, [orderId, onDismiss]);

  return (
    <div
      className="chef-cat-card"
      role="status"
      aria-live="polite"
    >
      <div className="chef-cat-stage" aria-hidden="true">
        <div className="chef-cat-runner">
          <svg
            width="92"
            height="72"
            viewBox="0 0 110 86"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
          >
            {/* Wagging tail */}
            <path
              className="cat-tail"
              d="M22 57C10 55 8 43 16 39"
              stroke="#F2B705"
              strokeWidth="5"
              strokeLinecap="round"
            />
            {/* Body */}
            <ellipse cx="42" cy="56" rx="20" ry="15" fill="#F2B705" stroke="#0F4D2E" strokeWidth="2.5" />
            {/* Apron */}
            <path
              d="M36 47H54C56 54 55 62 50 67H39C36 62 35 55 36 47Z"
              fill="#FFFDF7"
              stroke="#0F4D2E"
              strokeWidth="2"
            />
            {/* Paws walking */}
            <ellipse className="cat-paw-back" cx="31" cy="70" rx="6" ry="4" fill="#FFFDF7" stroke="#0F4D2E" strokeWidth="2" />
            <ellipse className="cat-paw-front" cx="50" cy="70" rx="6" ry="4" fill="#FFFDF7" stroke="#0F4D2E" strokeWidth="2" />
            {/* Head */}
            <circle cx="52" cy="36" r="14" fill="#F2B705" stroke="#0F4D2E" strokeWidth="2.5" />
            {/* Ears */}
            <path d="M40 28L38 17L47 24Z" fill="#F2B705" stroke="#0F4D2E" strokeWidth="2" strokeLinejoin="round" />
            <path d="M56 23L65 16L64 28Z" fill="#F2B705" stroke="#0F4D2E" strokeWidth="2" strokeLinejoin="round" />
            {/* Chef hat */}
            <path
              d="M41 22C38 17 41 11 46 12C48 7 56 7 58 12C63 11 66 17 62 22Z"
              fill="#FFFDF7"
              stroke="#0F4D2E"
              strokeWidth="2"
              strokeLinejoin="round"
            />
            <rect x="42" y="20" width="19" height="6" rx="2" fill="#FFFDF7" stroke="#0F4D2E" strokeWidth="2" />
            {/* Face */}
            <circle cx="48" cy="36" r="1.9" fill="#0F4D2E" />
            <circle cx="57" cy="36" r="1.9" fill="#0F4D2E" />
            <path d="M51 39.5L52.5 41L54 39.5" stroke="#C62828" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M46 41C48.5 43.5 56 43.5 58.5 41" stroke="#0F4D2E" strokeWidth="1.6" strokeLinecap="round" />
            {/* Whiskers */}
            <path d="M35 37H42M35 41H42M62 37H69M62 41H69" stroke="#0F4D2E" strokeWidth="1.4" strokeLinecap="round" />
            {/* Steaming bowl carried forward */}
            <g className="cat-bowl">
              <path
                className="cat-steam"
                d="M78 36C78 32 81 31 81 27"
                stroke="#C9CED3"
                strokeWidth="2.2"
                strokeLinecap="round"
              />
              <path
                className="cat-steam-2"
                d="M87 35C87 31 90 30 90 26"
                stroke="#0F4D2E"
                strokeWidth="2"
                strokeLinecap="round"
                strokeOpacity="0.65"
              />
              <path
                d="M66 43H100C100 54 93 60 83 60C73 60 66 54 66 43Z"
                fill="#0F4D2E"
                stroke="#0F4D2E"
                strokeWidth="2"
              />
              <ellipse cx="83" cy="43" rx="16.5" ry="4" fill="#F2B705" stroke="#0F4D2E" strokeWidth="1.8" />
              <circle cx="78" cy="42.5" r="2" fill="#C62828" />
              <circle cx="88" cy="42.5" r="2" fill="#FFFDF7" />
              {/* Paw holding bowl */}
              <circle cx="67" cy="50" r="4.5" fill="#FFFDF7" stroke="#0F4D2E" strokeWidth="2" />
            </g>
          </svg>
        </div>
      </div>

      <div style={{ flex: 1, minWidth: 0 }}>
        <strong className="font-heading" style={{ fontSize: "1rem", display: "block" }}>
          Chef Cat is on it! Order {shortOrderNumber(orderId)} placed.
        </strong>
        <span className="muted" style={{ fontSize: "0.84rem" }}>
          Live status updates will appear right here in the chat.
        </span>
      </div>

      <button
        type="button"
        className="btn btn-outline btn-sm"
        onClick={onDismiss}
        aria-label="Dismiss order celebration"
      >
        Done
      </button>
    </div>
  );
}
