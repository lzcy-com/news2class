export async function withProgress(url:string,body:object,report:(message:string)=>void,signal?:AbortSignal){
  const res=await fetch(url,{method:"POST",headers:{"Content-Type":"application/json",Accept:"application/x-ndjson"},body:JSON.stringify(body),signal});
  if(!res.body||!res.headers.get("content-type")?.includes("ndjson")){
    const result=await res.json();
    if(!res.ok)throw Error(result.error);
    return result;
  }
  const reader=res.body.pipeThrough(new TextDecoderStream()).getReader();
  let pending="";
  while(true){
    const {value,done}=await reader.read();
    if(done)throw Error("连接中断，请重试");
    const lines=(pending+value).split("\n");
    pending=lines.pop()!;
    for(const line of lines){
      const event=JSON.parse(line);
      if(event.type==="started")window.dispatchEvent(new Event("n2c-task-started"));
      if(event.type==="result")return event.value;
      if(event.type==="error")throw Error(event.value);
      if(event.type==="output")report(event.value);
    }
  }
}
