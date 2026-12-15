// Part 2b, the "addMoney" section in English: Add money and the real-USDC check. The English words
// live in their own modules; this file gathers them into the shape pt-BR and es must fill
// (Catalog["addMoney"]).
import { ADD_MONEY_COPY } from "../../add-money";
import { REAL_USDC_COPY } from "../../real-usdc";

export const addMoneyEn = {
  ...ADD_MONEY_COPY,
  realUsdc: REAL_USDC_COPY,
};
