/**
 * Database functions raise stable UPPER_SNAKE codes (see supabase/migrations).
 * This maps them to user-facing text without leaking internal details.
 */
const GAME_ERROR_MESSAGES: Record<string, string> = {
  INSUFFICIENT_FUNDS: "You don't have enough Football Coins for that.",
  IDEMPOTENCY_KEY_REUSED: "That request was already processed.",
  TEAM_LIMIT_REACHED: "You can save up to 5 squads.",
  TEAM_NOT_FOUND: "That squad could not be found.",
  CAPTAIN_NOT_IN_TEAM: "The captain must be one of the team's players.",
  NOT_AUTHENTICATED: "Please sign in again.",
  WALLET_NOT_FOUND: "Your wallet could not be found.",
  CAPTAIN_NOT_STARTER: "Your captain must be in the starting XI.",
  CARD_NOT_OWNED: "One of those cards isn't in your collection.",
  DUPLICATE_PLAYER: "A player can only appear once in a squad.",
  INVALID_LINEUP: "That line-up isn't valid. Please reload and try again.",
  LAST_TEAM: "You need at least one squad.",
  CARD_NOT_AVAILABLE: "That card isn't available to buy.",
  COLLECTION_FULL: "Your collection is full (500 cards).",
  PACK_NOT_AVAILABLE: "That pack isn't available.",
  PACK_LIMIT_REACHED: "You've reached today's limit for this pack. Try again tomorrow.",
  INVALID_IDEMPOTENCY_KEY: "That request was malformed. Please try again.",
  STADIUM_LEVEL_CHANGED: "Your stadium changed in the meantime. Please review the new level and try again.",
  STADIUM_MAX_LEVEL: "That part of your stadium is already at the maximum level.",
  STADIUM_NOT_FOUND: "Your stadium could not be found.",
  MATCH_COOLDOWN: "Catch your breath — you can kick off again in a few seconds.",
  MATCH_DAILY_LIMIT: "That's all the matches for today. Come back tomorrow!",
  INVALID_MATCH: "The match could not be recorded. Please try again.",
  NOT_COMPLETED: "Not finished yet — keep going!",
  ALREADY_CLAIMED: "You've already claimed this reward.",
  CHALLENGE_NOT_FOUND: "That challenge isn't available any more.",
  ACHIEVEMENT_NOT_FOUND: "That achievement doesn't exist.",
  INVALID_LEADERBOARD: "That leaderboard doesn't exist.",
  CANNOT_CHALLENGE_SELF: "You can't challenge your own club.",
  OPPONENT_NOT_FOUND: "That manager's club isn't available to play right now.",
  OPPONENT_NOT_READY: "That manager doesn't have a full starting XI yet.",
  LEAGUE_NOT_FOUND: "That league could not be found, or you aren't a member of it.",
  NOT_LEAGUE_OWNER: "Only the league's owner can change its rules.",
  LEAGUE_STARTED: "The league has played its first match, so its rules can't change any more.",
  LEAGUE_FULL: "That league is full.",
  LEAGUE_LIMIT_REACHED: "You can own up to 5 leagues.",
  INVALID_LEAGUE_NAME: "League names have 3 to 30 characters.",
  INVALID_LEAGUE_RULES: "Those rules aren't valid. Please check them and try again.",
  LEAGUE_RULES_CHANGED: "The league's rules have just changed. Reload the page to see them, then kick off again.",
  LIVE_ROOM_NOT_FOUND: "This invitation isn't open any more. Ask your friend for a new one.",
  INVALID_LIVE_ROOM: "That match can't be arranged. Please try again.",
  CAREER_EXISTS: "You already have a player. Retire them first to start a new career.",
  CAREER_NOT_FOUND: "You don't have a player yet. Make one first.",
  MATCH_NOT_FOUND: "This match could not be found.",
  CREW_NOT_FOUND: "This invitation isn't open any more. Ask your friend for a new one.",
  CREW_FULL: "This team is full already. Ask your friend to open a bigger match.",
  INVALID_CREW: "That match can't be arranged. Please try again.",
  INVALID_CAREER_PLAYER: "That player can't be made. Please check the name and the number.",
  INVALID_TRAINING: "Your player has changed in the meantime. Reload the page and try again.",
  NOT_ENOUGH_POINTS: "You don't have enough skill points for that.",
  OPPONENT_NOT_IN_LEAGUE: "That manager isn't a member of this league.",
};

const DEFAULT_MESSAGE = "Something went wrong. Please try again.";

export function toUserMessage(error: { message?: string } | null | undefined): string {
  if (!error?.message) return DEFAULT_MESSAGE;
  const code = error.message.trim();
  return GAME_ERROR_MESSAGES[code] ?? DEFAULT_MESSAGE;
}
