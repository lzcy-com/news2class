import {generatePaper,paperPlan} from "@/lib/prompts/wholePaper";
import { respond, type Emit } from "@/lib/ai/stream";
import { NextResponse } from "next/server";
import {validated} from "@/lib/ai/validated";
import {revisions} from "@/lib/db/papers";
import { getAdaptedArticleById } from "@/lib/db";
import type { QuizType } from "@/lib/db/types";
import {kinds,quizRequest} from "@/lib/prompts/quiz";

export function POST(req: Request) {
  return respond(req, generate);
}

async function generate(req: Request, emit?: Emit) {
  try {
    const body = (await req.json()) as {
      sections?: unknown;allowRepeat?:boolean;continueFrom?:number;
      adaptedArticleId: number;
      quizType: QuizType;
      count?: number;
      customRequirement?: string;
      manual?: boolean;plan?:unknown;prior?:unknown;
    };

    const article = getAdaptedArticleById(Number(body.adaptedArticleId));
    if (!article) {
      return NextResponse.json({ error: "目标时文不存在" }, { status: 404 });
    }

    if(body.sections!==undefined){
      const plan=paperPlan.safeParse(body.sections);
      if(!plan.success)return NextResponse.json({error:"请选择题型，每种题型可设置 1 至 10 题"},{status:400});
      const previous=body.continueFrom!==undefined?revisions(article.id)[0]:undefined;
      if(body.continueFrom!==undefined&&(!previous||previous.id!==body.continueFrom)){
        return NextResponse.json({error:"试卷已发生变化，请刷新后重试。"},{status:409});
      }
      const result=await generatePaper(article,plan.data,body.customRequirement,emit,body.allowRepeat!==false,previous?.value);
      return NextResponse.json({ok:true,...result});
    }

    const quizType: QuizType = body.quizType || "reading_choice";
    const count = Number(body.count ?? 4);
    if (
      !Number.isInteger(count) ||
      count < 1 ||
      count > 10 ||
      !["reading_choice", "vocab_fill", "cloze", "grammar_fill"].includes(quizType)
    ) {
      return NextResponse.json({ error: "请选择有效题型和 1 至 10 题的题量" }, { status: 400 });
    }

    if (body.manual === true) {
      const choice = quizType === "reading_choice" || quizType === "cloze";
      const quiz = {
        adapted_article_id: article.id,
        quiz_type: quizType,
        title: article.title,
        passage_with_blanks: ["cloze", "grammar_fill"].includes(quizType)
          ? article.paragraphs.map((p) => p.en).join("\n\n")
          : undefined,
        word_bank: quizType === "vocab_fill" ? Array.from({ length: count }, () => "") : undefined,
        questions: Array.from({ length: count }, (_, i) => ({
          id: String(i + 1),
          question: "",
          answer: "",
          explanation_zh: "",
          options: choice ? ["", "", "", ""] : undefined,
        })),
      };
      return NextResponse.json({ ok: true, quiz });
    }

    const type=kinds.parse(quizType);
    const {request,parse}=quizRequest(article,type,count,body.customRequirement);
    const part=await validated({...request,emit,timeoutMs:120000},parse,undefined,{once:true});
    return NextResponse.json({ok:true,quiz:{...part,adapted_article_id:article.id}});
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "出题失败" },
      { status: 500 }
    );
  }
}
