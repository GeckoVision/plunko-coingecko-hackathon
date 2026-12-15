// Part 2c's sections, gathered so each catalog file spreads them with one line at the start of its
// object (the parallel part 2b appends at the end). English must never import the catalog back at
// run time; the other languages import its type only.
import { ERRORS_EN } from "./errors.en";
import { ERRORS_ES } from "./errors.es";
import { ERRORS_PT_BR } from "./errors.pt-BR";
import { LEARN_EN } from "./learn.en";
import { LEARN_ES } from "./learn.es";
import { LEARN_PT_BR } from "./learn.pt-BR";
import { NEWS_EN } from "./news.en";
import { NEWS_ES } from "./news.es";
import { NEWS_PT_BR } from "./news.pt-BR";

export const PART2C_EN = { ...LEARN_EN, ...ERRORS_EN, ...NEWS_EN };
export const PART2C_PT_BR = { ...LEARN_PT_BR, ...ERRORS_PT_BR, ...NEWS_PT_BR };
export const PART2C_ES = { ...LEARN_ES, ...ERRORS_ES, ...NEWS_ES };
