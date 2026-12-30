/** Implemented distribution and manual-sharing capabilities, not a launch promise. */
export const SUPPORTED_DESTINATIONS = [
  'YouTube',
  'YouTube Shorts',
  'Instagram Reels',
  'TikTok',
  'Facebook Reels',
  'Threads',
  'LinkedIn',
  'Pinterest',
  'X',
  'Bluesky',
  'Telegram',
  'Reddit',
] as const

// Promote optional destinations here only after a production publishing test.
export const LAUNCH_DESTINATIONS = ['YouTube', 'YouTube Shorts'] as const

/** Backward-compatible capability list. New public copy should use LAUNCH_DESTINATIONS. */
export const DESTINATIONS = SUPPORTED_DESTINATIONS

/** Platform keys derived from the labels, so the two cannot disagree. */
export const DESTINATION_KEYS: string[] = SUPPORTED_DESTINATIONS.map(
  (destination) => destination.split(' ')[0].toLowerCase()
)

/**
 * Counts the displayed formats and services, not unique platforms.
 */
export const DESTINATION_COUNT = LAUNCH_DESTINATIONS.length
