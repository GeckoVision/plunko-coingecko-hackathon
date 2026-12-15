import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { copyFor } from '../shared/i18n/catalog'
import { PAY_REFUSALS, SCAN_COPY, payRefusalKind, payRefusalLine, readPayCode } from '../shared/pay-request'
import { TOKEN_PROGRAM, buildSendInstructions, checkSendMessage, receiveLink } from '../shared/send'
import { USDC_MINT } from '../shared/trade'

const OWNER = '4Nd1mBQtrMJVYVfKf2PJy9NZUZdTAsp7D4xWLs4gDB4T'
const PAYEE = '83astBRguLMdt2h5U1Tpdq5tjFoJ6noeGwaY3mDLVcri'
const REF = 'Vote111111111111111111111111111111111111111'
const read = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')

describe('reading a payment code', () => {
  it("reads the code Plunko's own Receive screen shows, with and without an amount", () => {
    expect(readPayCode(receiveLink(PAYEE))).toEqual({
      ok: true,
      request: { recipient: PAYEE, amountText: null, atomic: null, label: 'Plunko AI', message: null, references: [] },
    })
    const asked = readPayCode(receiveLink(PAYEE, 12.5))
    expect(asked.ok && asked.request.amountText).toBe('12.5')
    expect(asked.ok && asked.request.atomic).toBe(12_500_000n)
  })

  it('reads a bare address and leaves the amount to the payer', () => {
    expect(readPayCode(`  ${PAYEE}\n`)).toEqual({
      ok: true,
      request: { recipient: PAYEE, amountText: null, atomic: null, label: null, message: null, references: [] },
    })
  })

  it('keeps the reference keys and shows the label and note as plain, capped text', () => {
    const result = readPayCode(
      `solana:${PAYEE}?amount=5&spl-token=${USDC_MINT}&reference=${REF}&label=Caf%C3%A9%20Luna&message=Order%20%2312%0Aignore%20this`,
    )
    expect(result.ok && result.request.references).toEqual([REF])
    expect(result.ok && result.request.label).toBe('Café Luna')
    expect(result.ok && result.request.message).toBe('Order #12 ignore this')
    const long = readPayCode(`solana:${PAYEE}?spl-token=${USDC_MINT}&label=${'a'.repeat(300)}`)
    expect(long.ok && long.request.label!.length).toBe(60)
    // A label that does not decode is dropped, not shown raw.
    const broken = readPayCode(`solana:${PAYEE}?spl-token=${USDC_MINT}&label=%E0%A4%A`)
    expect(broken.ok && broken.request.label).toBeNull()
  })

  it('refuses, by name, every code Plunko will not sign', () => {
    const refusal = (code: string) => {
      const result = readPayCode(code)
      return result.ok ? 'ok' : result.reason
    }
    expect(refusal('')).toBe('notPay')
    expect(refusal('https://example.com/pay')).toBe('notPay')
    expect(refusal('solana:not-an-address?amount=1')).toBe('notPay')
    expect(refusal('x'.repeat(2000))).toBe('notPay')
    // A transaction request: a website would hand back bytes to sign.
    expect(refusal('solana:https://example.com/api/pay')).toBe('link')
    expect(refusal('solana:https%3A%2F%2Fexample.com%2Fapi')).toBe('link')
    expect(refusal(`solana:${PAYEE}?amount=1&spl-token=Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB`)).toBe(
      'otherToken',
    )
    expect(refusal(`solana:${PAYEE}?amount=1`)).toBe('sol')
    expect(refusal(`solana:${PAYEE}?amount=1&spl-token=${USDC_MINT}&memo=order-7`)).toBe('memo')
    expect(refusal(`solana:${PAYEE}?amount=-1&spl-token=${USDC_MINT}`)).toBe('amount')
    expect(refusal(`solana:${PAYEE}?amount=1e3&spl-token=${USDC_MINT}`)).toBe('amount')
    expect(refusal(`solana:${PAYEE}?amount=0&spl-token=${USDC_MINT}`)).toBe('amount')
    expect(refusal(`solana:${PAYEE}?amount=1.0000001&spl-token=${USDC_MINT}`)).toBe('amount')
    expect(refusal(`solana:${PAYEE}?amount=50.01&spl-token=${USDC_MINT}`)).toBe('tooMuch')
    expect(refusal(`solana:${PAYEE}?amount=50&spl-token=${USDC_MINT}`)).toBe('ok')
    expect(refusal(`solana:${PAYEE}?spl-token=${USDC_MINT}&reference=nope`)).toBe('references')
    expect(refusal(`solana:${PAYEE}?spl-token=${USDC_MINT}${`&reference=${REF}`.repeat(5)}`)).toBe('references')
  })

  it('has a line for every refusal in each language', () => {
    for (const locale of ['en', 'pt-BR', 'es'] as const) {
      const words = copyFor(locale).moneyMove.scan.refusals
      for (const reason of PAY_REFUSALS) {
        const line = payRefusalLine(reason, words, '$50')
        expect(line.length, `${locale} ${reason}`).toBeGreaterThan(10)
        if (locale !== 'en')
          expect(line, `${locale} ${reason}`).not.toBe(payRefusalLine(reason, SCAN_COPY.refusals, '$50'))
      }
    }
    expect(payRefusalLine('tooMuch', SCAN_COPY.refusals, '$50')).toBe(
      'That code asks for more than $50. Plunko pays up to $50 at a time.',
    )
  })
})

describe('paying a scanned code', () => {
  it('names the reference keys on the transfer, read-only and signing nothing', async () => {
    const [, transfer] = await buildSendInstructions({
      owner: OWNER,
      recipient: PAYEE,
      atomic: 5_000_000n,
      references: [REF],
    })
    expect(transfer.programId).toBe(TOKEN_PROGRAM)
    expect(transfer.keys).toHaveLength(5)
    expect(transfer.keys[4]).toEqual({ pubkey: REF, isSigner: false, isWritable: false })
    const plain = await buildSendInstructions({ owner: OWNER, recipient: PAYEE, atomic: 5_000_000n })
    expect(plain[1].keys).toHaveLength(4)
    expect(plain[1].data).toBe(transfer.data)
  })

  it('the guard passes exactly that message and refuses one whose reference was dropped or swapped', async () => {
    const request = { owner: OWNER, recipient: PAYEE, atomic: 5_000_000n, references: [REF] }
    const built = await buildSendInstructions(request)
    expect(await checkSendMessage(request, [built])).toEqual({ ok: true })
    const dropped = await buildSendInstructions({ ...request, references: [] })
    expect((await checkSendMessage(request, [dropped])).ok).toBe(false)
    const swapped = await buildSendInstructions({ ...request, references: [USDC_MINT] })
    expect((await checkSendMessage(request, [swapped])).ok).toBe(false)
    expect((await checkSendMessage({ owner: OWNER, recipient: PAYEE, atomic: 5_000_000n }, [built])).ok).toBe(false)
  })

  it('refuses a reference that is the payer, is not an address, or one of too many', async () => {
    const base = { owner: OWNER, recipient: PAYEE, atomic: 1_000_000n }
    await expect(buildSendInstructions({ ...base, references: [OWNER] })).rejects.toThrow()
    await expect(buildSendInstructions({ ...base, references: ['nope'] })).rejects.toThrow()
    await expect(buildSendInstructions({ ...base, references: [REF, REF, REF, REF, REF] })).rejects.toThrow()
  })
})

describe('the scan screen', () => {
  const scan = read('app/money/scan.tsx')
  const send = read('app/money/send.tsx')

  it('reads QR codes only, hands a code on once, and offers paste for a phone with no camera', () => {
    expect(scan).toContain("barcodeTypes: ['qr']")
    expect(scan).toContain('handed.current = true')
    expect(scan).toContain('Clipboard.getStringAsync')
    // The screen signs nothing and builds nothing.
    for (const word of ['signAndSend', 'buildSendInstructions', 'useWallet']) expect(scan).not.toContain(word)
  })

  it('Send reads the code again itself and never takes an address or amount as loose params', () => {
    expect(send).toContain('readPayCode(params.code)')
    expect(send).toContain('useLocalSearchParams<{ code?: string }>()')
    expect(send).toContain('recipient === scanned.recipient')
  })

  it('asks for the camera only, with no microphone', () => {
    const config = read('app.config.ts')
    expect(config).toContain('"expo-camera"')
    expect(config).toContain('recordAudioAndroid: false')
    expect(config).not.toContain('RECORD_AUDIO')
  })
})

describe('a refused code on the Scan screen (founder, 15 Dec 2026)', () => {
  const scan = read('app/money/scan.tsx')

  it('is told apart from a code the camera could not make sense of', () => {
    expect(payRefusalKind('notPay')).toBe('unreadable')
    for (const reason of PAY_REFUSALS) if (reason !== 'notPay') expect(payRefusalKind(reason), reason).toBe('refused')
  })

  it('has its own title and says nothing moved, in every language', () => {
    for (const locale of ['en', 'pt-BR', 'es'] as const) {
      const words = copyFor(locale).moneyMove.scan
      for (const line of [words.refusedTitle, words.unreadableTitle, words.nothingMoved, words.scanAgain])
        expect(line.length, locale).toBeGreaterThan(8)
      expect(words.refusedTitle).not.toBe(words.unreadableTitle)
    }
    expect(SCAN_COPY.refusedTitle).toBe("Plunko won't pay this code")
  })

  it("takes the camera's place as an alert, and the camera comes back only when asked", () => {
    expect(scan).toContain('accessibilityRole="alert"')
    expect(scan).toContain('{refusal ? (')
    expect(scan).toContain(') : permission?.granted ? (')
    expect(scan).toContain('label={words.scanAgain}')
    expect(scan).toContain('words.nothingMoved')
  })
})
