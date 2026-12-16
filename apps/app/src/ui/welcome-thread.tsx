/**
 * One thread strung through three generations, like beadwork; the diamond is you. Drawn for the
 * Welcome screen's night field, so its colours are the same in both themes.
 */
export const WelcomeThread = (props: { size: number }) => (
  <svg class="welcome-thread" viewBox="0 0 280 200" width={props.size} aria-hidden="true">
    <path
      d="M140 26 C140 44 70 44 70 66 L210 66 C240 66 240 112 210 112 L70 112 C40 112 40 158 70 158 L206 158 c10 -8 18 -2 14 6 c-3 6 -12 4 -10 -2"
      fill="none"
      stroke="var(--pd-ochre)"
      stroke-width="3"
      stroke-linecap="round"
    />
    <circle cx="140" cy="24" r="6" fill="var(--pd-ochre)" />
    <g fill="var(--pd-pale)">
      <rect x="98" y="58" width="22" height="16" rx="4" />
      <rect x="160" y="58" width="22" height="16" rx="4" />
      <rect x="76" y="104" width="22" height="16" rx="4" />
      <rect x="129" y="104" width="22" height="16" rx="4" />
      <rect x="182" y="104" width="22" height="16" rx="4" />
      <rect x="70" y="150" width="22" height="16" rx="4" />
      <rect x="110" y="150" width="22" height="16" rx="4" />
      <rect x="190" y="150" width="22" height="16" rx="4" />
    </g>
    <path
      d="M161 149 l9 9 -9 9 -9 -9z"
      fill="var(--pd-madder)"
      stroke="var(--pd-pale)"
      stroke-width="2"
    />
  </svg>
)
