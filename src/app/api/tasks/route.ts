import {stopTask} from "@/lib/tasks/control";
import { NextResponse } from "next/server";
import { listAllTasks } from "@/lib/tasks/manager";

export async function GET() {
  return NextResponse.json({ tasks: listAllTasks() });
}

export async function DELETE(req:Request){
  const id=new URL(req.url).searchParams.get("id");
  return id&&stopTask(id)?Response.json({ok:true}):Response.json({error:"任务已结束"},{status:409});
}
