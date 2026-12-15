// Scan to pay (founder, 15 Dec 2026): the phone's camera reads a payment code and Plunko pays it
// in digital dollars from the saver's own wallet. This module reads the code; nothing in it moves
// money. A code is a Solana Pay transfer request ("solana:<address>?amount=..&spl-token=..") or a
// bare address. Everything in a code is untrusted: the label and message are shown as what the
// code says, never as who the payee is, and the address shown before signing is what gets signed.
//
// Plunko refuses, by name, what it will not sign: a code that points at a website (a transaction
// request, which would have Plunko sign bytes it did not build), a token other than USDC, SOL, a
// required memo, and an amount over the send cap.
import { SEND_MAX_REFERENCES, SEND_MAX_USD, isSolanaAddress, sendAtomic } from './send'
import { USDC_MINT } from './trade'

export const PAY_REFUSALS = Object.freeze([
  'notPay',
  'link',
  'otherToken',
  'sol',
  'memo',
  'amount',
  'tooMuch',
  'references',
] as const)
export type PayRefusal = (typeof PAY_REFUSALS)[number]

export interface PayRequest {
  recipient: string
  /** The amount the code asks for, as typed in the code ("5", "12.50"); null when the payer types it. */
  amountText: string | null
  /** The same in USDC atomic units; null with amountText. */
  atomic: bigint | null
  /** What the code calls itself. Untrusted; shown as the code's own words. */
  label: string | null
  message: string | null
  /** Solana Pay reference keys, named on the transfer so the payee can find it. */
  references: string[]
}

export type PayRead = { ok: true; request: PayRequest } | { ok: false; reason: PayRefusal }

const LABEL_MAX = 60
const MESSAGE_MAX = 120
/** A scanned code longer than this is not a payment code. */
export const PAY_CODE_MAX = 1024

/** Control characters and the two Unicode line separators. */
const CONTROL = new RegExp('[\\u0000-\\u001f\\u007f\\u2028\\u2029]', 'g')

function shown(raw: string | undefined, max: number): string | null {
  if (raw === undefined) return null
  let text: string
  try {
    text = decodeURIComponent(raw.replace(/\+/g, ' '))
  } catch {
    return null
  }
  // Control characters and line breaks never reach the screen.
  const clean = text.replace(CONTROL, ' ').replace(/\s+/g, ' ').trim()
  if (!clean) return null
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean
}

/** Read a scanned or pasted code. Pure. */
export function readPayCode(text: string): PayRead {
  const trimmed = typeof text === 'string' ? text.trim() : ''
  if (!trimmed || trimmed.length > PAY_CODE_MAX) return { ok: false, reason: 'notPay' }
  if (isSolanaAddress(trimmed)) {
    return {
      ok: true,
      request: { recipient: trimmed, amountText: null, atomic: null, label: null, message: null, references: [] },
    }
  }
  if (!/^solana:/i.test(trimmed)) return { ok: false, reason: 'notPay' }
  const rest = trimmed.slice('solana:'.length)
  // A transaction request: the code names a website that would hand back a transaction to sign.
  if (/^https?(:|%3a)/i.test(rest)) return { ok: false, reason: 'link' }
  const cut = rest.indexOf('?')
  const recipient = cut === -1 ? rest : rest.slice(0, cut)
  if (!isSolanaAddress(recipient)) return { ok: false, reason: 'notPay' }

  const params = new Map<string, string[]>()
  for (const pair of cut === -1 ? [] : rest.slice(cut + 1).split('&')) {
    if (!pair) continue
    const eq = pair.indexOf('=')
    const name = eq === -1 ? pair : pair.slice(0, eq)
    params.set(name, [...(params.get(name) ?? []), eq === -1 ? '' : pair.slice(eq + 1)])
  }
  const one = (name: string) => params.get(name)?.[0]

  if (one('memo') !== undefined) return { ok: false, reason: 'memo' }
  const token = one('spl-token')
  const amountRaw = one('amount')
  if (token !== undefined && token !== USDC_MINT) return { ok: false, reason: 'otherToken' }
  // With no token named, a Solana Pay amount is in SOL.
  if (token === undefined && amountRaw !== undefined) return { ok: false, reason: 'sol' }

  let amountText: string | null = null
  let atomic: bigint | null = null
  if (amountRaw !== undefined) {
    if (!/^\d{1,9}(\.\d{1,6})?$/.test(amountRaw)) return { ok: false, reason: 'amount' }
    if (Number(amountRaw) > SEND_MAX_USD) return { ok: false, reason: 'tooMuch' }
    atomic = sendAtomic(amountRaw)
    if (atomic === null) return { ok: false, reason: 'amount' }
    amountText = amountRaw
  }

  const references = params.get('reference') ?? []
  if (references.length > SEND_MAX_REFERENCES || references.some((key) => !isSolanaAddress(key)))
    return { ok: false, reason: 'references' }

  return {
    ok: true,
    request: {
      recipient,
      amountText,
      atomic,
      label: shown(one('label'), LABEL_MAX),
      message: shown(one('message'), MESSAGE_MAX),
      references,
    },
  }
}

/** Scan to pay, in English; collected as en.moneyMove.scan. */
export const SCAN_COPY = {
  eyebrow: 'Pay',
  title: 'Scan to pay',
  lead: 'Point the camera at a payment code. You see the address and the amount before anything is signed.',
  cameraA11y: 'Camera, looking for a payment code',
  allow: 'Plunko uses the camera only to read a payment code. Nothing is recorded or sent.',
  allowButton: 'Allow the camera',
  blocked: "The camera is turned off for Plunko. Turn it on in the phone's settings, or paste the code.",
  openSettings: 'Open settings',
  paste: 'Paste a code instead',
  pasteEmpty: 'The clipboard has no payment code.',
  /** On the Send screen, above the fields a code filled in. */
  fromCode: 'From the code you scanned',
  /** "The code calls itself: Café Luna". The label is the code's own claim. */
  codeLabel: (label: string) => `The code calls itself: ${label}`,
  codeMessage: (message: string) => `Its note: ${message}`,
  /** "About AR$ 7.250 at CoinGecko's price now." */
  aboutLocal: (amount: string) => `About ${amount} at CoinGecko's price now.`,
  scanButton: 'Scan a payment code',
  /** The refusal card: the code was read and Plunko will not pay it. */
  refusedTitle: "Plunko won't pay this code",
  /** The refusal card when the code is not a payment code at all. */
  unreadableTitle: 'This is not a payment code',
  nothingMoved: 'Nothing was signed. Nothing left your wallet.',
  scanAgain: 'Scan another code',
  refusals: {
    notPay: 'That is not a payment code Plunko can read.',
    link: 'That code points to a website that would write the payment for you. Plunko only signs payments it builds itself.',
    otherToken: 'That code asks for a token other than USDC. Plunko pays in digital dollars (USDC).',
    sol: 'That code asks for SOL. Plunko pays in digital dollars (USDC).',
    memo: "That code needs a memo attached. Plunko doesn't pay those.",
    amount: "The amount in that code can't be read.",
    tooMuch: (max: string) => `That code asks for more than ${max}. Plunko pays up to ${max} at a time.`,
    references: "That code names accounts Plunko can't read.",
  },
} as const

/** The refusal in the reader's words; `max` is the send cap, formatted. */
export type PayRefusalWords = Record<Exclude<PayRefusal, 'tooMuch'>, string> & { tooMuch: (max: string) => string }

export function payRefusalLine(reason: PayRefusal, words: PayRefusalWords, max: string): string {
  return reason === 'tooMuch' ? words.tooMuch(max) : words[reason]
}

/**
 * How the Scan screen presents a refusal. A code that was READ and refused (wrong token, a website
 * link, too much) is not the camera failing: it gets its own title, so it never looks like a
 * reading error (founder, 15 Dec 2026). Only a code that is not a payment code is "unreadable".
 */
export function payRefusalKind(reason: PayRefusal): 'refused' | 'unreadable' {
  return reason === 'notPay' ? 'unreadable' : 'refused'
}
