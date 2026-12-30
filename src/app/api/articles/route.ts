import { NextResponse } from "next/server";
import { getAdaptedArticles, getDb } from "@/lib/db";

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const grade = searchParams.get("grade") || "all";
    const starredOnly = searchParams.get("starred") === "true";
    const search = searchParams.get("search") || "";

    const allArticles = getAdaptedArticles({ grade, starredOnly, search });
    const db = getDb();
    const info=db.prepare("SELECT saved FROM paper_versions WHERE article_id=? ORDER BY id DESC LIMIT 1");
    const image=db.prepare("SELECT image_url FROM raw_articles WHERE id=?");
    const groups=new Map<string,typeof allArticles>();
    for(const a of allArticles){
      const key=a.raw_article_id?"raw-"+a.raw_article_id:a.source_url||"solo-"+a.id;
      if(!groups.has(key))groups.set(key,[]);
      groups.get(key)!.push(a);
    }
    const projects=Array.from(groups.values()).map(group=>{
      const versions=group.map(a=>({...a,updated:String(info.get(a.id)?.saved||a.created_at)}));
      const latest=versions[0];
      return {...latest,image_url:latest.raw_article_id?image.get(latest.raw_article_id)?.image_url:null,
        modified:versions.map(v=>v.updated).sort().at(-1)!};
    }).sort((a,b)=>b.modified.localeCompare(a.modified));
    const page=Math.max(1,Number(searchParams.get("page"))||1);
    return NextResponse.json({articles:projects.slice((page-1)*12,page*12),total:projects.length});
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to list articles" },
      { status: 500 }
    );
  }
}
