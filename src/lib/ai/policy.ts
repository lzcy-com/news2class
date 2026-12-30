import type { AppSettings } from "../db/types";
import {getRemotePreset} from "./providers";

export const temperatures = {
  news: .15, translation: .1, terms: .1, facts: .1, adapt: .3, paper: .3,
  reading_choice: .35, vocab_fill: .25, cloze: .35, grammar_fill: .15
};
export type Task = keyof typeof temperatures;
export const promptVersion = "teaching-2.2";

export function policyFor(model:string) {
  // Conservative transport budgets, not a ranking of providers.
  const reasoning = /(?:^|[/_-])(?:o[134]|gpt-5\w*|reasoner|r1|thinking)(?:[.\-_]|$)/i.test(model);
  const small = /(?:mini|nano|lite|turbo|flash|[-:]8k\b|\b[1-8]b\b)/i.test(model);
  const large = /(?:opus|sonnet|[-:]128k\b|[-:]256k\b)/i.test(model);
  return {
    reasoning, small,
    batch: small ? 3 : large ? 8 : 5,
    inputChars: small ? 9000 : large ? 48000 : 24000,
    translateChars: small ? 3600 : large ? 9000 : 6000
  };
}
export function modelName(s:AppSettings) {
  const id=s.active_provider;
  return s.provider_configs?.[id]?.model || getRemotePreset(id)?.defaultModel ||
    String(s[(id+"_model") as keyof AppSettings] || "");
}
