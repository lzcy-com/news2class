import {z} from "zod";
const part=z.object({
  quiz_type:z.enum(["reading_choice","vocab_fill","cloze","grammar_fill"]),
  title:z.string().nullish(),instruction_zh:z.string().nullish(),
  passage_with_blanks:z.string().nullish(),word_bank:z.array(z.string()).nullish(),
  questions:z.array(z.object({skill:z.string().optional(),difficulty:z.string().optional(),id:z.coerce.string(),question:z.string(),answer:z.string(),
    explanation_zh:z.string(),blank_index:z.number().int().positive().nullish(),
    options:z.array(z.string()).nullish()})).min(1)
});
export const paperFormat=z.array(part).max(4).refine(rows=>new Set(rows.map(r=>r.quiz_type)).size===rows.length);
