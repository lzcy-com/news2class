"use client";

export type DoodleKind = "grade" | "speech" | "paper" | "sources" | "ai" | "system";

/**
 * Hand-drawn pastel candy stationery doodle stickers for Settings cards.
 * Uses delicate ink strokes + soft macaron watercolor fills matching the homepage paper-plane style.
 */
export function DoodleSticker({ kind }: { kind: DoodleKind }) {
  const stroke = "#4b5e58";

  if (kind === "grade") {
    // Graduation cap + pastel stars (butter + mint + peach)
    return (
      <svg
        className="doodle-sticker"
        width="64"
        height="52"
        viewBox="0 0 64 52"
        fill="none"
        aria-hidden="true"
      >
        <path
          d="M8 22L31 12L54 22L31 32L8 22Z"
          fill="var(--candy-mint)"
          stroke={stroke}
          strokeWidth="1.7"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M17 26.5V35.5C17 38.5 23.5 41.5 31 41.5C38.5 41.5 45 38.5 45 35.5V26.5"
          fill="var(--candy-butter)"
          stroke={stroke}
          strokeWidth="1.7"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M50 24V36"
          stroke={stroke}
          strokeWidth="1.6"
          strokeLinecap="round"
        />
        <circle
          cx="50"
          cy="38.5"
          r="2.8"
          fill="var(--candy-peach)"
          stroke={stroke}
          strokeWidth="1.5"
        />
        <path
          d="M55 10L56.3 13L59.5 13.4L57 15.6L57.7 18.8L55 17.1L52.3 18.8L53 15.6L50.5 13.4L53.7 13L55 10Z"
          fill="var(--candy-butter)"
          stroke={stroke}
          strokeWidth="1.2"
          strokeLinejoin="round"
        />
        <circle cx="11" cy="11" r="2.2" fill="var(--candy-rose)" />
      </svg>
    );
  }

  if (kind === "speech") {
    // Pastel headphones + floating music note (lavender + rose + butter)
    return (
      <svg
        className="doodle-sticker"
        width="64"
        height="52"
        viewBox="0 0 64 52"
        fill="none"
        aria-hidden="true"
      >
        <path
          d="M14 31C14 19.5 21.5 12 31 12C40.5 12 48 19.5 48 31"
          stroke={stroke}
          strokeWidth="1.9"
          strokeLinecap="round"
        />
        <rect
          x="10"
          y="28"
          width="8.5"
          height="14.5"
          rx="4.2"
          fill="var(--candy-lavender)"
          stroke={stroke}
          strokeWidth="1.7"
        />
        <rect
          x="43.5"
          y="28"
          width="8.5"
          height="14.5"
          rx="4.2"
          fill="var(--candy-rose)"
          stroke={stroke}
          strokeWidth="1.7"
        />
        <path
          d="M54 15V7.5L60 6V13.5"
          stroke={stroke}
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle
          cx="52.3"
          cy="15.5"
          r="2.2"
          fill="var(--candy-butter)"
          stroke={stroke}
          strokeWidth="1.3"
        />
        <circle
          cx="58.3"
          cy="14"
          r="2.2"
          fill="var(--candy-mint)"
          stroke={stroke}
          strokeWidth="1.3"
        />
        <circle cx="9" cy="16" r="2.2" fill="var(--candy-butter)" />
      </svg>
    );
  }

  if (kind === "paper") {
    // Fountain pen + little blossom stamp (peach + rose + butter)
    return (
      <svg
        className="doodle-sticker"
        width="64"
        height="52"
        viewBox="0 0 64 52"
        fill="none"
        aria-hidden="true"
      >
        <path
          d="M18 39L22 25L41 9L48 16L29 35L18 39Z"
          fill="var(--candy-peach)"
          stroke={stroke}
          strokeWidth="1.7"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M36 13.5L43.5 21"
          stroke={stroke}
          strokeWidth="1.6"
          strokeLinecap="round"
        />
        <path
          d="M18 39L24.5 32.5"
          stroke={stroke}
          strokeWidth="1.5"
          strokeLinecap="round"
        />
        <path
          d="M11 43C18 41 25 45 33 43C40 41.3 46 43.5 52 42"
          stroke={stroke}
          strokeWidth="1.4"
          strokeLinecap="round"
          strokeDasharray="3 3"
        />
        <circle cx="52" cy="28" r="3" fill="var(--candy-rose)" />
        <circle cx="56" cy="31" r="3" fill="var(--candy-rose)" />
        <circle cx="52" cy="34" r="3" fill="var(--candy-rose)" />
        <circle cx="48" cy="31" r="3" fill="var(--candy-rose)" />
        <circle
          cx="52"
          cy="31"
          r="2.1"
          fill="var(--candy-butter)"
          stroke={stroke}
          strokeWidth="1.1"
        />
      </svg>
    );
  }

  if (kind === "sources") {
    // Paper airplane with dotted flight trail + pastel sky cloud
    return (
      <svg
        className="doodle-sticker"
        width="66"
        height="52"
        viewBox="0 0 66 52"
        fill="none"
        aria-hidden="true"
      >
        <path
          d="M10 38C15 35 19 37 22 33C25 29 24 25 28 23"
          stroke={stroke}
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeDasharray="3 3.5"
        />
        <path
          d="M25 21L56 10L44 37L36 27L25 21Z"
          fill="var(--candy-sky)"
          stroke={stroke}
          strokeWidth="1.7"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M56 10L36 27L35 35L40 31"
          fill="var(--candy-mint)"
          stroke={stroke}
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="16" cy="17" r="3.2" fill="var(--candy-butter)" />
        <circle cx="55" cy="37" r="2.2" fill="var(--candy-peach)" />
      </svg>
    );
  }

  if (kind === "ai") {
    // Magic sparkle wand + pastel stars (lavender + butter + rose)
    return (
      <svg
        className="doodle-sticker"
        width="64"
        height="52"
        viewBox="0 0 64 52"
        fill="none"
        aria-hidden="true"
      >
        <path
          d="M14 42L36 20"
          stroke={stroke}
          strokeWidth="2.4"
          strokeLinecap="round"
        />
        <path
          d="M42 9L44.6 16.4L52 19L44.6 21.6L42 29L39.4 21.6L32 19L39.4 16.4L42 9Z"
          fill="var(--candy-butter)"
          stroke={stroke}
          strokeWidth="1.6"
          strokeLinejoin="round"
        />
        <path
          d="M22 14L23.3 17.7L27 19L23.3 20.3L22 24L20.7 20.3L17 19L20.7 17.7L22 14Z"
          fill="var(--candy-lavender)"
          stroke={stroke}
          strokeWidth="1.3"
          strokeLinejoin="round"
        />
        <circle cx="50" cy="34" r="3" fill="var(--candy-rose)" />
        <circle cx="29" cy="38" r="2.2" fill="var(--candy-mint)" />
      </svg>
    );
  }

  // system: Fluffy pastel cloud + sparkle stars (mint + sky + butter)
  return (
    <svg
      className="doodle-sticker"
      width="64"
      height="52"
      viewBox="0 0 64 52"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M17 38H46C51 38 54.5 34.8 54.5 30.3C54.5 26.2 51.4 23 47.4 22.6C46.3 16.8 41.3 12.5 35.2 12.5C29.8 12.5 25.2 16 23.6 21C22.9 20.8 22.1 20.7 21.3 20.7C16.2 20.7 12 24.7 12 29.5C12 34.3 14.2 38 17 38Z"
        fill="var(--candy-sky)"
        stroke={stroke}
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M27 29C27.8 30.5 29.2 31.2 31 31.2C32.8 31.2 34.2 30.5 35 29"
        stroke={stroke}
        strokeWidth="1.4"
        strokeLinecap="round"
      />
      <circle cx="24" cy="26.5" r="1.2" fill={stroke} />
      <circle cx="38" cy="26.5" r="1.2" fill={stroke} />
      <circle cx="21" cy="29.5" r="2.2" fill="var(--candy-rose)" opacity="0.7" />
      <circle cx="41" cy="29.5" r="2.2" fill="var(--candy-rose)" opacity="0.7" />
      <path
        d="M52 10L53.2 13L56.2 14.2L53.2 15.4L52 18.4L50.8 15.4L47.8 14.2L50.8 13L52 10Z"
        fill="var(--candy-butter)"
        stroke={stroke}
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
      <circle cx="13" cy="15" r="2.4" fill="var(--candy-mint)" />
    </svg>
  );
}
