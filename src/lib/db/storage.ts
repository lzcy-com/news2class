import fs from "node:fs";
import path from "node:path";
import {DatabaseSync} from "node:sqlite";
import {randomUUID,createHash} from "node:crypto";
import {gzipSync,gunzipSync} from "node:zlib";
import {z} from "zod";
import {baseline} from "./schema";
import {paperFormat} from "./paperFormat";
import pkg from "../../../package.json";

// Version zero is the unpublished workspace. Append future migrations in release order.
const migrations=[(db:DatabaseSync)=>{
  db.exec(baseline);
  db.exec("DROP TABLE IF EXISTS reading_fit; DROP TABLE IF EXISTS ai_reading_fit;");
  const save=db.prepare("UPDATE paper_versions SET content=? WHERE id=?");
  for(const row of db.prepare("SELECT id,content FROM paper_versions").all()){
    const paper=paperFormat.parse(JSON.parse(String(row.content)));
    save.run(JSON.stringify(paper),row.id);
  }
}];
export const version=migrations.length;
const tables=["settings","news_sources","raw_articles","reading_notes","article_keywords",
  "adapted_articles","article_photos","hidden_terms","selected_terms","local_grade_v1","paper_versions"];
const portableSettings=["default_grade","default_region_mode","paper_org_name","paper_logo","speech_lang",
  "speech_voice","speech_rate","speech_pitch","cache_images","fetch_mode"];
const preferences=portableSettings.map(k=>"'"+k+"'").join(",");
const tableVersion=(db:DatabaseSync)=>Number(db.prepare("PRAGMA user_version").get()?.user_version);
const term=z.object({term:z.string(),meaning_zh:z.string(),phonetic:z.string()});
const fields:Record<string,Record<string,z.ZodTypeAny>>={
  raw_articles:{keywords:z.array(z.object({en:z.string(),zh:z.string()}))},
  adapted_articles:{paragraphs:z.array(z.object({en:z.string(),zh:z.string()})),readability_metrics:z.object({})},
  reading_notes:{notes:z.object({words:z.array(term),phrases:z.array(term)})},
  article_photos:{photos:z.array(z.object({before:z.number(),url:z.string()}))},
  selected_terms:{item:term},
  paper_versions:{content:paperFormat}
};
function verify(db:DatabaseSync){
  if(db.prepare("PRAGMA integrity_check").get()?.integrity_check!=="ok"||db.prepare("PRAGMA foreign_key_check").get())
    throw Error("数据完整性检查未通过");
  for(const [table,checks] of Object.entries(fields)){
    for(const row of db.prepare("SELECT "+Object.keys(checks).join(",")+" FROM "+table).iterate()){
      for(const [field,format] of Object.entries(checks))format.parse(JSON.parse(String(row[field])));
    }
  }
}
function transaction<T>(db:DatabaseSync,work:()=>T){
  db.exec("BEGIN IMMEDIATE");
  try{const value=work();db.exec("COMMIT");return value}
  catch(e){db.exec("ROLLBACK");throw e}
}
const backups=(dir:string)=>path.join(dir,"backups");
export function history(dir:string){
  const folder=backups(dir);
  if(!fs.existsSync(folder))return [];
  return fs.readdirSync(folder).filter(n=>/^(manual|upgrade|weekly|restore)-[\d-]+\.db$/.test(n))
    .map(name=>{
      const st=fs.statSync(path.join(folder,name));
      return {name,time:st.mtimeMs,size:st.size};
    }).sort((a,b)=>b.time-a.time);
}
function snapshot(db:DatabaseSync,dir:string,kind:"manual"|"upgrade"|"weekly"|"restore"){
  const folder=backups(dir);
  fs.mkdirSync(folder,{recursive:true,mode:0o700});
  const file=path.join(folder,kind+"-"+Date.now()+".db");
  const scratch=path.join(folder,randomUUID()+".partial");
  try{
    db.prepare("VACUUM INTO ?").run(scratch);
    fs.chmodSync(scratch,0o600);
    const copy=new DatabaseSync(scratch,{readOnly:true});
    try{
      if(copy.prepare("PRAGMA integrity_check").get()?.integrity_check!=="ok")throw Error("无法验证备份");
    }finally{copy.close()}
    fs.renameSync(scratch,file);
  }finally{fs.rmSync(scratch,{force:true})}
  if(kind==="weekly")for(const old of history(dir).filter(v=>v.name.startsWith("weekly-")).slice(4))
    fs.unlinkSync(path.join(folder,old.name));
}
export function createUpgradeSnapshot(db:DatabaseSync,dir:string){
  snapshot(db,dir,"upgrade");
}
export function createManualSnapshot(db:DatabaseSync,dir:string){
  snapshot(db,dir,"manual");
}
export function deleteBackup(dir:string,name:string){
  if(!history(dir).some(h=>h.name===name))throw Error("找不到指定的备份文件");
  fs.unlinkSync(path.join(backups(dir),name));
}
export function initialize(db:DatabaseSync,dir:string){
  const before=tableVersion(db);
  if(before>version)throw Error("备课资料来自更新版本，请启动新版时文工坊");
  const existing=db.prepare("SELECT 1 FROM sqlite_master WHERE name='raw_articles'").get();
  const last=existing&&db.prepare("SELECT value FROM settings WHERE key='installed_release'").get()?.value;
  if(typeof last==="string"&&last.localeCompare(pkg.version,"en",{numeric:true})>0)
    throw Error("备课资料来自更新版本，请启动新版时文工坊");
  if(existing&&(before<version||last!==pkg.version))snapshot(db,dir,"upgrade");
  if(before<version||last!==pkg.version){
    transaction(db,()=>{
      for(let i=before;i<version;i++){
        migrations[i](db);
        db.exec("PRAGMA user_version="+(i+1));
      }
      verify(db);
      db.prepare("INSERT OR REPLACE INTO settings(key,value) VALUES ('installed_release',?)").run(pkg.version);
    });
  }
  if(existing&&before===version&&last===pkg.version){
    const latest=history(dir)[0];
    if(!latest||Date.now()-latest.time>7*86400000)snapshot(db,dir,"weekly");
  }
}

const limit=256*1024*1024;
const hash=(data:Buffer)=>createHash("sha256").update(data).digest();
export function exportData(db:DatabaseSync){
  const raw=transaction(db,()=>{
    verify(db);
    const rows=Object.fromEntries(tables.map(table=>[table,db.prepare("SELECT * FROM "+table+
      (table==="settings"?" WHERE key IN ("+preferences+")":"")).all()]));
    return Buffer.from(JSON.stringify({app:"News2Class",version,rows}));
  });
  const zipped=gzipSync(raw);
  if(raw.length>limit||zipped.length>64*1024*1024-32)throw Error("资料超过文件备份上限，请使用本机备份");
  return Buffer.concat([hash(zipped),zipped]);
}
function loadFile(db:DatabaseSync,buffer:Buffer){
  const body=buffer.subarray(32);
  if(!hash(body).equals(buffer.subarray(0,32)))throw Error("备份文件校验失败");
  const data=JSON.parse(gunzipSync(body,{maxOutputLength:limit}).toString());
  if(data.app!=="News2Class"||data.version!==version)throw Error("请使用相同资料版本的备份文件");
  for(const table of tables){
    const rows=data.rows[table];
    const cols=db.prepare("PRAGMA table_info("+table+")").all().map(row=>String(row.name));
    const insert=db.prepare("INSERT INTO "+table+" VALUES ("+cols.map(()=>"?").join(",")+")");
    if(!Array.isArray(rows))throw Error("缺少数据表");
    for(const row of rows){
      if(table==="settings"&&!portableSettings.includes(row.key))throw Error("不支持此配置");
      if(Object.keys(row).length!==cols.length||!cols.every(k=>Object.hasOwn(row,k)))throw Error("数据字段错误");
      insert.run(...cols.map(k=>row[k]));
    }
  }
  verify(db);
}
export function restore(db:DatabaseSync,dir:string,input:Buffer|string,apply:boolean){
  if(typeof input==="string"&&!history(dir).some(h=>h.name===input))throw Error("找不到备份");
  const stage=typeof input==="string"?new DatabaseSync(path.join(backups(dir),input),{readOnly:true}):new DatabaseSync(":memory:");
  try{
    if(typeof input==="string"){
      if(tableVersion(stage)>version)throw Error("请用新版恢复");
      verify(stage);
    }else{
      stage.exec(baseline);
      transaction(stage,()=>loadFile(stage,input));
    }
    const count=(table:string)=>Number(stage.prepare("SELECT count(*) n FROM "+table).get()?.n);
    const summary={articles:count("raw_articles"),adapted:count("adapted_articles"),papers:count("paper_versions")};
    if(apply){
      snapshot(db,dir,"restore");
      transaction(db,()=>{
        for(const table of [...tables].reverse())db.exec("DELETE FROM "+table+(table==="settings"?" WHERE key IN ("+preferences+")":""));
        for(const table of tables){
          const cols=db.prepare("PRAGMA table_info("+table+")").all().map(r=>String(r.name));
          const insert=db.prepare("INSERT INTO "+table+" VALUES ("+cols.map(()=>"?").join(",")+")");
          for(const row of stage.prepare("SELECT * FROM "+table+(table==="settings"?" WHERE key IN ("+preferences+")":"")).iterate())
            insert.run(...cols.map(k=>row[k]));
        }
        verify(db);
      });
    }
    return summary;
  }finally{stage.close()}
}
