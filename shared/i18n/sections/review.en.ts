// Part 2b, the "review" section in English: the signing review (VaultReview, TradeReview, the
// receipt, the costs), the wallet status row, the wallet path's messages and the vault lines. The
// English words live in their own modules; this file gathers them into the shape pt-BR and es must
// fill (Catalog["review"]).
import { PLUNKO_WALLET_BODY, PLUNKO_WALLET_TITLE, WALLET_IDLE_AT_SIGN, WALLET_STATUS_COPY } from "../../../lib/wallet/today-wallet";
import { planPart } from "../../best-fit";
import { BUY_REVIEW_COPY } from "../../buy";
import { RELAY_PREVIEW_COPY, REVIEW_SCREEN_COPY, WALLET_ROW_COPY } from "../../review-copy";
import { RPC_COPY } from "../../rpc-error";
import { DEPOSITS_BANNERS, VAULT_LINES, VAULT_REASONS, VAULT_SCREEN_COPY } from "../../vault";
import { WALLET_MESSAGE_LINES, WALLET_MESSAGES } from "../../wallet-messages";

export const reviewEn = {
  screen: REVIEW_SCREEN_COPY,
  relayPreview: RELAY_PREVIEW_COPY,
  buy: BUY_REVIEW_COPY,
  walletRow: {
    ...WALLET_ROW_COPY,
    status: WALLET_STATUS_COPY,
    plunkoTitle: PLUNKO_WALLET_TITLE,
    plunkoBody: PLUNKO_WALLET_BODY,
    idleAtSign: WALLET_IDLE_AT_SIGN,
  },
  rpc: RPC_COPY,
  messages: WALLET_MESSAGES,
  messageLines: WALLET_MESSAGE_LINES,
  vault: VAULT_LINES,
  vaultReasons: VAULT_REASONS,
  vaultScreen: VAULT_SCREEN_COPY,
  banner: DEPOSITS_BANNERS,
  /** Who runs each Kamino vault, after "You get vault shares back" on Sign. */
  runBy: { steady: planPart("steady").runBy ?? "", higher: planPart("higher").runBy ?? "" },
};
