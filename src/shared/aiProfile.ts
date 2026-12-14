/**
 * How much the AI is allowed to use. There is one setting, the generous one: the bigger model for
 * everything the user asks for, plenty of notes read, a long memory of the conversation, several
 * rounds of looking things up, suggested follow-ups and an automatic day brief. Spend is capped only
 * if the user sets a daily token limit (Settings → AI); the default is no cap.
 */
export type AiTier = 'extract' | 'chat'

export interface AiProfile {
  /** Note snippets sent with a question, and the length of each. */
  retrieveK: number
  snippetChars: number
  /** Earlier chat turns included so follow-up questions make sense. */
  historyTurns: number
  /** Which model answers questions / runs actions. */
  askTier: AiTier
  actionTier: AiTier
  /** Longest answer the model may write (output tokens). */
  maxOut: number
  /** Most text from notes, meetings or tasks packed into one action. */
  contextChars: number
  /** How many rounds of "look something up" the assistant may take before answering. */
  agentSteps: number
  /** Ask the model to suggest follow-up questions after an answer. */
  followups: boolean
  /** Allow one repair attempt when the model's JSON is invalid. */
  repair: boolean
  /** Do useful things before being asked (an automatic day brief on Home). */
  proactive: boolean
}

export const AI_PROFILE: AiProfile = {
  retrieveK: 16,
  snippetChars: 1500,
  historyTurns: 16,
  askTier: 'chat',
  actionTier: 'chat',
  maxOut: 4000,
  contextChars: 30000,
  agentSteps: 6,
  followups: true,
  repair: true,
  proactive: true
}

/** Trim text to a budget at a paragraph or sentence edge, marking the cut. */
export function fitContext(text: string, max: number): string {
  if (text.length <= max) return text
  const cut = text.slice(0, max)
  const edge = Math.max(cut.lastIndexOf('\n'), cut.lastIndexOf('. '))
  return (edge > max * 0.6 ? cut.slice(0, edge) : cut).trimEnd() + '\n[…shortened]'
}
