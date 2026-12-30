"use client";
import {PrintControls,LayoutControls,usePrintHeading} from "./PrintHeading";


import {A4Pages} from "./A4Pages";
import React, { useState } from "react";
import { GRADE_PROFILES } from "@/lib/curriculum/grades";
import { labels, option, stem, type Paper, type Part } from "@/lib/paper";
import type { AdaptedArticleRecord, QuizType } from "@/lib/db/types";

function heading(i: number) {
  return "一二三四五"[i] + "、";
}

function partTitle(p: Part): string {
  const bankCount = (p.word_bank || []).filter((w) => w.trim()).length;
  if (p.quiz_type === "vocab_fill" && bankCount > 0) {
    return `选词填空（${bankCount} 选 ${p.questions.length}）`;
  }
  return `${labels[p.quiz_type]}（共 ${p.questions.length} 小题）`;
}

function partDirections(p: Part): string {
  if (p.instruction_zh?.trim()) return p.instruction_zh.trim();
  if (p.quiz_type === "vocab_fill") {
    const bankCount = (p.word_bank || []).filter((w) => w.trim()).length;
    const extra = Math.max(0, bankCount - p.questions.length);
    const scope = p.passage_with_blanks?.trim() ? "阅读短文，从方框中选择适当的词填入空格" : "从方框中选择适当的词填入空格";
    return `${scope}，必要时可改变词形。每词限用一次${extra > 0 ? `，有 ${extra} 词多余` : ""}。`;
  }
  const map: Record<QuizType, string> = {
    reading_choice: "阅读下面短文，从每题所给的 A、B、C、D 四个选项中选出最佳选项。",
    vocab_fill: "从方框中选择适当的词填入空格，必要时可改变词形。",
    cloze: "阅读下面短文，从短文后各题所给的 A、B、C、D 四个选项中，选出可以填入空白处的最佳选项。",
    grammar_fill: "阅读下面短文，在空白处填入 1 个适当的单词或括号内单词的正确形式，并将答案写在短文下方横线上。",
  };
  return map[p.quiz_type];
}

/** Render inline blanks (______, ___(1)___, (1) ______) as clean wide handwriting lines */
function renderWithBlanks(text: string): React.ReactNode {
  const regex = /(_{2,}\s*\(\d+\)\s*_{2,}|\(\d+\)\s*_{2,}|_{3,})/g;
  const parts = text.split(regex);
  return parts.map((chunk, idx) => {
    if (!chunk) return null;
    if (/^_{2,}\s*\((\d+)\)\s*_{2,}$/.test(chunk)) {
      const num = chunk.match(/\((\d+)\)/)?.[1];
      return (
        <span key={idx} className="exam-inline-blank">
          <span className="exam-blank-num">({num})</span>
          <span className="exam-blank-line" />
        </span>
      );
    }
    if (/^\((\d+)\)\s*_{2,}$/.test(chunk)) {
      const num = chunk.match(/\((\d+)\)/)?.[1];
      return (
        <span key={idx} className="exam-inline-blank">
          <span className="exam-blank-num">({num})</span>
          <span className="exam-blank-line" />
        </span>
      );
    }
    if (/^_{3,}$/.test(chunk)) {
      return <span key={idx} className="exam-blank-line" />;
    }
    return <React.Fragment key={idx}>{chunk}</React.Fragment>;
  });
}

export function formatPaper(paper: Paper, answers: boolean, notes: boolean) {
  const body = paper
    .map((p, n) => {
      const isPassageBlankOnly =
        (p.quiz_type === "vocab_fill" || p.quiz_type === "grammar_fill") &&
        !!p.passage_with_blanks?.trim();
      const bank = (p.word_bank || []).filter((w) => w.trim());
      return [
        `${heading(n)}${partTitle(p)}`,
        partDirections(p),
        bank.length ? bank.join(" | ") : "",
        p.passage_with_blanks,
        ...(isPassageBlankOnly
          ? []
          : p.questions.map((q, i) => {
              if (p.quiz_type === "cloze" && q.options?.length) {
                return `${i + 1}. ${q.options.map(option).join("    ")}`;
              }
              return [i + 1 + ". " + (stem(q) || "____________"), ...(q.options ?? []).map(option)]
                .filter(Boolean)
                .join("\n");
            })),
      ]
        .filter(Boolean)
        .join("\n");
    })
    .join("\n\n");

  if (!answers) return body;

  const keySection = paper
    .map((p, n) => {
      const quick = p.questions.map((q, i) => `${i + 1}. ${q.answer}`).join("   ");
      const detail = notes
        ? "\n" +
          p.questions
            .map((q, i) => `${i + 1}. [${q.answer}] ${q.explanation_zh}`)
            .join("\n")
        : "";
      return `${heading(n)}${partTitle(p)}\n${quick}${detail}`;
    })
    .join("\n\n");

  return `${body}\n\n========== 参考答案${notes ? "与解析" : ""} ==========\n\n${keySection}`;
}

export default function ExportPaper({
  article,date,source,previewRef,
  paper,
}: {
  article: AdaptedArticleRecord;date:string;source:string;
  previewRef:React.Ref<()=>void>;
  paper: Paper;
}) {
  const [answers, setAnswers] = useState(false);
  const notes=answers;
  const body=paper.some(p=>p.quiz_type==="reading_choice");
  const [layout, setLayout] = useState("auto");
  const [margin,setMargin]=useState(20),[font,setFont]=useState(12),[leading,setLeading]=useState(1.75);

  const [pages,total]=useState(1);
  const [opened,open]=useState(false);
  const dialog=React.useRef<HTMLDialogElement>(null);
  function preview(){setAnswers(false);dialog.current?.showModal();open(true);dialog.current?.querySelector(".page-scroll")?.scrollTo(0,0)}
  React.useImperativeHandle(previewRef,()=>preview);
  React.useEffect(()=>{if(location.hash==="#export-sec")preview()},[]);
  const [notice, setNotice] = useState("");

  const gradeLabel =
    GRADE_PROFILES.find((g) => g.id === article.grade_level)?.label_zh || article.grade_level;
  const displayTitle=article.title;
  const {controls,orgName,logoUrl,info,footer:showFooter,student,source:byline}=usePrintHeading(gradeLabel,source,date,true);
  const subLine = [info,byline, answers ? "教师解析卷" : "学生卷"]
    .filter(Boolean)
    .join(" · ");

  const passage = body ? article.paragraphs.map((p) => p.en).join("\n\n") : "";
  const studentLine = student?"班级：__________　姓名：__________　学号：__________　得分：______":"";
  const text = [orgName, displayTitle, subLine, studentLine, passage, formatPaper(paper, answers, notes)]
    .filter(Boolean)
    .join("\n\n");

  async function downloadWord(){
    setNotice("正在排版…");
    try{
      const {makeWord}=await import("@/lib/wordPaper");
      const blob=await makeWord({title:displayTitle,orgName,logoUrl,subLine,studentLine,passage,paper,headings:paper.map((p,i)=>heading(i)+partTitle(p)),directions:paper.map(partDirections),font,leading,margin,layout,answers,notes,showFooter});
      const a=document.createElement("a");
      a.download=article.title+(answers?"-教师卷":"-学生卷")+".docx";
      a.href=URL.createObjectURL(blob);a.click();
      setTimeout(()=>URL.revokeObjectURL(a.href),5000);setNotice("已生成 Word 文档");
    }catch{setNotice("Word 导出失败，请检查校徽或重试")}
  }

  const sheet=(
      <div className="exam-sheet" style={{"--paper-font":font+"pt","--leading":leading} as React.CSSProperties} data-footer={showFooter}>
        <div className="exam-header">
          {(orgName || logoUrl) && (
            <div className="exam-org-row">
              {logoUrl && <img src={logoUrl} alt="" className="exam-logo" />}
              {orgName && <span>{orgName}</span>}
            </div>
          )}
          {displayTitle&&<div className="exam-title">{displayTitle}</div>}
          <div className="exam-subline">{subLine}</div>
          {student&&<table className="exam-student-table">
            <tbody>
              <tr>
                <td>班级：<span className="exam-info-line" /></td>
                <td>姓名：<span className="exam-info-line" /></td>
                <td>学号：<span className="exam-info-line" /></td>
                <td>得分：<span className="exam-info-line short" /></td>
              </tr>
            </tbody>
          </table>}
        </div>

        {passage && (
          <section className="exam-passage-sec">
            <div className="exam-passage-body">
              {article.paragraphs.map((p, idx) => (
                <p key={idx}>{p.en}</p>
              ))}
            </div>
          </section>
        )}

        {paper.map((p, n) => {
          const bank = (p.word_bank || []).filter((w) => w.trim());
          const isPassageBlankOnly =
            (p.quiz_type === "vocab_fill" || p.quiz_type === "grammar_fill") &&
            !!p.passage_with_blanks?.trim();
          const isCloze = p.quiz_type === "cloze";
          const longest = Math.max(
            0,
            ...p.questions.flatMap((q) => q.options?.map((o) => o.length) ?? [])
          );
          const cols =
            layout === "auto" ? (longest > 36 ? 1 : longest > 15 ? 2 : 4) : Number(layout);

          return (
            <section key={p.quiz_type} className="exam-part">
              <div className="exam-part-title">
                {heading(n)}
                {partTitle(p)}
              </div>
              <p className="exam-directions">{partDirections(p)}</p>

              {bank.length > 0 && (
                <div className="exam-wordbank">{bank.join("  |  ")}</div>
              )}

              {p.passage_with_blanks && (
                <div className="exam-cloze-text">
                  {p.passage_with_blanks.split(/\n+/).map((para, idx) => (
                    <p key={idx}>{renderWithBlanks(para)}</p>
                  ))}
                </div>
              )}

              {/* Cloze: compact single-row A/B/C/D per question (NO wasted blank line!) */}
              {isCloze && (
                <div className="exam-cloze-list">
                  {p.questions.map((q, i) => (
                    <div className="print-break-avoid exam-cloze-row" key={i}>
                      <span className="exam-cloze-num">{i + 1}.</span>
                      <div
                        className="exam-grid exam-cloze-opts"
                        style={{ gridTemplateColumns: `repeat(${cols},minmax(0,1fr))` }}
                      >
                        {(q.options ?? []).map((v, j) => (
                          <div key={j}>{option(v, j)}</div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Standard Reading Choice or Single-Sentence Vocab Fill */}
              {!isCloze && !isPassageBlankOnly && (
                <div className="exam-questions">
                  {p.questions.map((q, i) => (
                    <div className="print-break-avoid exam-question" key={i}>
                      <p className="exam-q-stem">
                        <strong>{i + 1}.</strong>{" "}
                        {renderWithBlanks(stem(q) || "____________")}
                      </p>
                      {!!q.options?.length && (
                        <div
                          className="exam-grid"
                          style={{ gridTemplateColumns: `repeat(${cols},minmax(0,1fr))` }}
                        >
                          {q.options.map((v, j) => (
                            <div key={j}>{option(v, j)}</div>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {/* Grammar Fill: dedicated numbered handwriting answer grid below passage */}
              {p.quiz_type === "grammar_fill" && (
                <div className="exam-write-grid print-break-avoid">
                  {p.questions.map((_q, i) => (
                    <div key={i} className="exam-write-cell">
                      <strong>{i + 1}.</strong>
                      <span className="exam-write-line" />
                    </div>
                  ))}
                </div>
              )}
            </section>
          );
        })}

        {answers && (
          <section className="exam-answer-key print-break-avoid">
            <div className="exam-answer-banner">参考答案{notes ? "与解析" : ""}</div>
            {paper.map((p, n) => (
              <div key={p.quiz_type} className="exam-key-group">
                <div className="exam-key-title">
                  {heading(n)}
                  {partTitle(p)}
                </div>
                <div className="exam-key-quick">
                  {p.questions.map((q, i) => (
                    <span key={i}>
                      <strong>{i + 1}.</strong> {q.answer}
                    </span>
                  ))}
                </div>
                {notes && (
                  <div className="exam-key-notes">
                    {p.questions.map((q, i) => (
                      <p key={i}>
                        <strong>
                          {i + 1}. [{q.answer}]
                        </strong>{" "}
                        {q.explanation_zh}
                      </p>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </section>
        )}
      </div>
  );
  return <>
    <dialog ref={dialog} onClose={()=>open(false)} className="sheet-dialog no-print" aria-label="试卷预览">
      <PrintControls quiz close={()=>dialog.current?.close()} word={downloadWord} text={text} name={article.title+(answers?"-教师卷":"-学生卷")} notice={notice} pages={pages}>
        <section>
          <h3>试卷内容</h3>
          <div className="version-switch journal-switch">
            <button aria-pressed={!answers} onClick={()=>setAnswers(false)}>学生卷</button>
            <button aria-pressed={answers} onClick={()=>setAnswers(true)}>教师卷</button>
          </div>
        </section>
        {controls}
        <LayoutControls font={font} resize={setFont} leading={leading} space={setLeading} margin={margin} pad={setMargin}>
          {paper.some(p=>p.questions.some(q=>q.options?.length))&&<label className="format-row">选项排列<select value={layout} onChange={e=>setLayout(e.target.value)}>{["auto","4","2","1"].map(n=><option key={n} value={n}>{n==="auto"?"自动":n+" 列"}</option>)}</select></label>}
        </LayoutControls>
      </PrintControls>
      <div className="page-scroll">
        {opened&&<A4Pages total={total} pages={pages} margin={margin} showFooter={showFooter}>{sheet}</A4Pages>}
      </div>
    </dialog>
    <style>{opened?"@media print{@page{margin:0;@bottom-center{content:none}}}":"@media print{@page{margin:"+margin+"mm;@bottom-center{content:"+(showFooter?"counter(page) ' / ' counter(pages)":"none")+"}}}"}</style>
    <div className="hidden print-only quiz-print">{opened?<A4Pages pages={pages} margin={margin} showFooter={showFooter}>{sheet}</A4Pages>:sheet}</div>
  </>;
}
