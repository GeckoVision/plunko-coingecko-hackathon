// Part 2b, the "moneyMove" section in English: Receive, Send, the shared pots, Track, Take out,
// It's in your wallet, Goal reached and Export my account. The English words live in their own
// modules; this file gathers them into the shape pt-BR and es must fill (Catalog["moneyMove"]).
import { EXPORT_COPY, exportElsewhere } from "../../export-account";
import { SCAN_COPY } from "../../pay-request";
import { POT_COPY, POT_ERRORS } from "../../pots";
import { RECEIVE_COPY, SEND_COPY, SEND_REFUSALS } from "../../send";
import { SOL_COPY } from "../../send-sol";
import { TAKE_OUT_COPY } from "../../take-out";
import { TRACK_LINES, TRACK_SCREEN_COPY } from "../../track-copy";

export const moneyMoveEn = {
  receive: RECEIVE_COPY,
  send: SEND_COPY,
  scan: SCAN_COPY,
  refusals: SEND_REFUSALS,
  sol: SOL_COPY,
  pots: POT_COPY,
  potErrors: POT_ERRORS,
  track: TRACK_LINES,
  trackScreen: TRACK_SCREEN_COPY,
  takeOut: TAKE_OUT_COPY,
  /** phoneElsewhere takes the web address (EXPORT_WEB_URL). */
  accountExport: { ...EXPORT_COPY, phoneElsewhere: exportElsewhere },
};
