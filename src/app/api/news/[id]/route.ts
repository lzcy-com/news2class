import {savedPhotos,recoverPhotos} from "@/lib/news/fetcher";
import {respond} from "@/lib/ai/stream";
import {getDb,getRawArticleById,getSettings,getAdaptedArticleById} from "@/lib/db";
import {selectedTerms,notesFor,originalFor,prepareReading,ready} from "@/lib/news/reading";

type Context={params:Promise<{id:string}>};
export async function GET(req:Request,{params}:Context){
  const id=Number((await params).id);
  const article=getRawArticleById(id);
  if(!article)return Response.json({error:"文章不存在"},{status:404});
  let warning="";
  if(new URL(req.url).searchParams.has("photos")&&article.original_content&&!savedPhotos(id)){
    await recoverPhotos(id,article.url,article.original_content).catch(()=>{});
  }
  if(new URL(req.url).searchParams.has("full")){
    try{article.original_content=await originalFor(id);article.image_url=getRawArticleById(id)?.image_url??null}
    catch{warning="暂时无法获取全文，可重试或打开原文。"}
  }
  article.photos=savedPhotos(id);
  const sets=getDb().prepare("SELECT id FROM adapted_articles WHERE raw_article_id=? ORDER BY id DESC").all(id)
    .map(row=>({article:getAdaptedArticleById(Number(row.id))})).filter(s=>s.article);
  const settings=getSettings();
  const fit=getDb().prepare("SELECT grade,reason FROM local_grade_v1 WHERE article_id=?").get(id);
  const hidden=getDb().prepare("SELECT term FROM hidden_terms WHERE article_id=?").all(id).map(v=>v.term);
  return Response.json({article,fit,hidden,extra:selectedTerms(id),notes:notesFor(id),sets,warning,ready:ready(),grade:settings.default_grade,region:settings.default_region_mode});
}

export async function POST(req:Request,{params}:Context){
  return respond(req,async (_,emit)=>{
  const id=Number((await params).id);
  try{
    await prepareReading(id,progress=>emit?.("output",JSON.stringify(progress)));
    return Response.json({ok:true,title_zh:getRawArticleById(id)?.title_zh,translated_content:getRawArticleById(id)?.translated_content,notes:notesFor(id)});
  }catch(e){return Response.json({error:e instanceof Error?e.message:"翻译失败"},{status:502})}
  });
}
