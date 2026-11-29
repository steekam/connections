// The Fork mark (docs/brand/identity.md): one stem, two branches, the shared relative at the fork.
const Branches = () => (
  <>
    <path
      d="M50 84V60M50 60L28 26M50 60L72 26"
      fill="none"
      stroke="currentColor"
      stroke-width="8"
      stroke-linecap="round"
      stroke-linejoin="round"
    />
    <path
      class="mark-diamond"
      d="M50 47L61 60L50 73L39 60Z"
      stroke="var(--color-mark-outline, currentColor)"
      stroke-width="4"
      stroke-linejoin="round"
    />
  </>
)

export const ForkMark = () => (
  <svg class="mark" viewBox="0 0 100 100" aria-hidden="true">
    <rect
      x="5"
      y="5"
      width="90"
      height="90"
      rx="10"
      fill="none"
      stroke="currentColor"
      stroke-width="8"
    />
    <Branches />
  </svg>
)

/** The fork without its frame, for places that already have a frame, like an icon tile. */
export const ForkIcon = () => (
  <svg class="icon" viewBox="18 18 64 72" aria-hidden="true">
    <Branches />
  </svg>
)

export const Wordmark = () => (
  <span class="wordmark">
    <ForkMark />
    tawi
  </span>
)
