import {classify} from "@/lib/news/themes";
import {cleanKeywords, isUnsafeForStudents} from "@/lib/news/keywords";
import { NextResponse } from "next/server";
import {
  getAllSources, getDb,
  getDashboardStats,
  getSettings,

  queryRawArticles,
} from "@/lib/db";

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const days = Number(searchParams.get("days") || "7");
    const category = searchParams.getAll("category");
    const sourceId = searchParams.getAll("sourceId");
    const keyword = searchParams.getAll("keyword");
    const search = searchParams.get("search") || "";

    const from = searchParams.get("from");
    const until = searchParams.get("until");
    if ([from, until].some(value => value && !Number.isFinite(Date.parse(value)))) {
      return NextResponse.json({error: "日期无效"}, {status: 400});
    }
    const filters = {
      from: from || undefined, until: until || undefined,
      days: Number.isFinite(days) && days >= 0 ? days : 7,
      category, search,
    };
    const topics=searchParams.getAll("theme");
    const includeUnsafe=searchParams.get("includeAll")==="1";
    const fit=new Map(getDb().prepare("SELECT * FROM local_grade_v1").all().map(row=>[Number(row.article_id),row]));
    const grades=searchParams.getAll("fit");
    const length=searchParams.get("length"),prep=searchParams.get("prep");
    const limits:Record<string,[number,number]>={short:[1,200],"300":[201,300],"400":[301,400],"500":[401,500],"800":[501,800],long:[801,Infinity]};
    const bounds=length&&limits[length];
    const favorites=new Set(getDb().prepare("SELECT raw_article_id FROM adapted_articles WHERE is_starred=1").all().map(r=>Number(r.raw_article_id)));
    const collect=(range:typeof filters)=>queryRawArticles({...range,limit:-1})
      .filter(a=>includeUnsafe||!isUnsafeForStudents(a.title,a.summary))
      .map(a=>({...a,fit:fit.get(a.id),favorite:favorites.has(a.id),keywords:cleanKeywords(a.keywords),themes:classify(a)}))
      .filter(a=>{
        const words=a.original_content?.trim().split(/\s+/).length||0;
        return (!bounds||words>=bounds[0]&&words<=bounds[1])&&
          (!prep||(prep==="star"?a.favorite:prep==="yes"?!!a.adapted_count:!a.adapted_count));
      });
    const matchesTheme=(a:{themes:string[]})=>!topics.length||a.themes.some(t=>topics.includes(t));
    const pool=collect(filters);
    const cloudDays=Number(searchParams.get("cloudDays")??filters.days);
    const cloudPool=searchParams.has("cloudDays")?collect({...filters,days:cloudDays,from:searchParams.get("cloudFrom")||undefined,until:searchParams.get("cloudUntil")||undefined}):pool;
    const normalize=(v:string)=>v.trim().toLowerCase().replace(/\s+/g," ");
    const aliases=new Map<string,string>();
    for(const a of [...cloudPool,...pool])for(const k of a.keywords){
      const en=normalize(k.en),zh=normalize(k.zh);
      const key=aliases.get(en)||aliases.get(zh)||en;
      if(en)aliases.set(en,key);
      if(zh)aliases.set(zh,key);
    }
    const canonical=(s:string)=>aliases.get(normalize(s))||normalize(s);
    const terms=new Set(keyword.map(canonical));
    const matches=terms.size?pool.filter(a=>a.keywords.some(k=>terms.has(canonical(k.en)))):pool;
    const themeCounts:Record<string,number>={all:0},gradeCounts:Record<string,number>={all:0},sourceCounts:Record<string,number>={all:0};
    const matchesGrade=(a:typeof pool[number])=>!grades.length||grades.includes(String(a.fit?.grade||"none"));
    const matchesSource=(a:typeof pool[number])=>!sourceId.length||sourceId.includes(a.source_id);
    for(const a of matches){
      const g=matchesGrade(a),t=matchesTheme(a),src=matchesSource(a);
      if(g&&src){themeCounts.all++;for(const id of a.themes)themeCounts[id]=(themeCounts[id]??0)+1}
      if(t&&src){gradeCounts.all++;const id=String(a.fit?.grade||"none");gradeCounts[id]=(gradeCounts[id]??0)+1}
      if(g&&t){sourceCounts.all++;sourceCounts[a.source_id]=(sourceCounts[a.source_id]??0)+1}
    }
    const articles=matches.filter(a=>matchesTheme(a)&&matchesGrade(a)&&matchesSource(a));
    const buckets=new Map<string,{keyword_en:string;keyword_zh:string;count:number;score:number;example:string;example_en:string}>();
    for(const a of cloudPool.filter(a=>matchesTheme(a)&&matchesGrade(a)&&matchesSource(a))){
      const seen=new Set<string>();
      a.keywords.forEach((k,i)=>{
        const id=canonical(k.en);
        if(!id||seen.has(id))return;
        seen.add(id);
        const row=buckets.get(id)??{keyword_en:k.en,keyword_zh:k.zh,count:0,score:0,example:a.title_zh||a.title,example_en:a.title};
        row.count++;row.score+=1/(1+i*.2);buckets.set(id,row);
      });
    }
    const wordCloud=[...buckets.values()].sort((a,b)=>b.score-a.score).filter((k,i)=>i<32||terms.has(canonical(k.keyword_en)));
    for(const a of articles)a.keywords=a.keywords.map(k=>{const row=buckets.get(canonical(k.en));return row?{en:row.keyword_en,zh:row.keyword_zh}:k});
    const stats = getDashboardStats();
    const counts = getDb().prepare("SELECT source_id, COUNT(*) total FROM raw_articles GROUP BY source_id").all();
    const sources = getAllSources().map(s=>({...s,total:counts.find(c=>c.source_id===s.id)?.total??0}));
    const settings = getSettings();

    return NextResponse.json({
      articles: articles.map(({original_content,translated_content,...a})=>({...a,
        word_count: original_content ? original_content.trim().split(/\s+/).filter(Boolean).length : 0,
        summary:a.summary?.trim()&&a.summary!==a.title?a.summary:original_content?.trim().slice(0,320),
        summary_zh:a.summary_zh?.trim()&&a.summary_zh!==a.title_zh?a.summary_zh:translated_content?.trim().slice(0,150)
      })),
      wordCloud,themeCounts,gradeCounts,sourceCounts,
      stats,
      sources,
      defaultGrade: settings.default_grade,
      defaultRegionMode: settings.default_region_mode,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load news" },
      { status: 500 }
    );
  }
}
