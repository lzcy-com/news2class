import {savedPhotos} from "@/lib/news/fetcher";
import {cacheRemoteImage} from "@/lib/media/images";
export async function GET(_:Request,{params}:{params:Promise<{id:string}>}){
  const photos=savedPhotos(Number((await params).id))||[];
  const items=await Promise.all(photos.map(async p=>({...p,url:await cacheRemoteImage(p.url)})));
  const available=items.filter(p=>p.url?.startsWith("/api/media/images/"));
  return Response.json({photos:available,missing:items.length-available.length});
}
