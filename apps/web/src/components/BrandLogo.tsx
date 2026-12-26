interface BrandLogoProps {
  size?: number;
}

/**
 * Original Twiggy Genie bowl-and-steam logo mark.
 */
export function BrandLogo({ size = 30 }: BrandLogoProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 36 36"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      style={{ flexShrink: 0 }}
    >
      <rect width="36" height="36" rx="10" fill="#0F4D2E" />
      <path
        d="M12.5 14.5C12.5 12.2 14.2 11.8 14.2 9.5"
        stroke="#F2B705"
        strokeWidth="2.1"
        strokeLinecap="round"
      />
      <path
        d="M18 14C18 11.4 19.7 11 19.7 8.4"
        stroke="#FFFDF7"
        strokeWidth="2.1"
        strokeLinecap="round"
      />
      <path
        d="M23.5 14.5C23.5 12.4 25 11.8 25 9.8"
        stroke="#F2B705"
        strokeWidth="2.1"
        strokeLinecap="round"
      />
      <path
        d="M7.5 18.5H28.5C28.5 24.1 24.1 28 18 28C11.9 28 7.5 24.1 7.5 18.5Z"
        fill="#FFFDF7"
      />
      <path
        d="M10.2 21H25.8"
        stroke="#F2B705"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <path
        d="M13.5 28.2H22.5"
        stroke="#C9CED3"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
    </svg>
  );
}
