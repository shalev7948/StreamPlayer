const OWNER="shalev7948", REPO="StreamPlayer", BRANCH="main", CATALOG="data/catalog.json", RELEASE_TAG="streamplayer-videos";
const MAX_UPLOAD=90*1024*1024;
const cors={"access-control-allow-origin":"*","access-control-allow-methods":"GET,POST,DELETE,OPTIONS","access-control-allow-headers":"Authorization,Content-Type,X-File-Name,X-Season,X-Episode,X-Episode-Title","access-control-max-age":"86400"};
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{...cors,"content-type":"application/json; charset=utf-8","cache-control":"no-store"}});
const err=(message,status=400)=>json({ok:false,error:message},status);
function auth(req){const h=req.headers.get("authorization")||"";return h.startsWith("Bearer ")?h.slice(7).trim():"";}
async function gh(token,path,opts={}){const r=await fetch("https://api.github.com"+path,{...opts,headers:{"Authorization":"Bearer "+token,"Accept":"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28",...(opts.headers||{})}});const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.message||"GitHub API "+r.status);return d;}
async function getCatalog(token){const d=await gh(token,`/repos/${OWNER}/${REPO}/contents/${CATALOG}?ref=${BRANCH}`);const raw=atob(d.content.replace(/\n/g,""));const bytes=Uint8Array.from(raw,c=>c.charCodeAt(0));return {catalog:JSON.parse(new TextDecoder().decode(bytes)),sha:d.sha};}
async function saveCatalog(token,catalog,sha){const bytes=new TextEncoder().encode(JSON.stringify(catalog,null,2));let binary="";for(const b of bytes)binary+=String.fromCharCode(b);return gh(token,`/repos/${OWNER}/${REPO}/contents/${CATALOG}`,{method:"PUT",headers:{"content-type":"application/json"},body:JSON.stringify({message:"Update catalog via StreamPlayer API",branch:BRANCH,sha,content:btoa(binary)})});}
const slug=s=>(s||"").toLowerCase().normalize("NFKD").replace(/[^a-z0-9-]+/g,"-").replace(/^-+|-+$/g,"").slice(0,70);
function safeName(s){return (s||"episode.bin").replace(/[\\/\0]/g,"_").replace(/[^\w.()\- א-ת]/g,"_").slice(0,180)||"episode.bin";}
async function handler(req){
 if(req.method==="OPTIONS")return new Response(null,{headers:cors});
 const u=new URL(req.url),p=u.pathname.replace(/\/+$/,"").split("/").filter(Boolean);
 if(p[0]!=="v1")return err("Unknown endpoint",404);
 if(req.method==="GET"&&p.length===2&&p[1]==="health")return json({ok:true,service:"StreamPlayer API",version:"1.0"});
 const token=auth(req);if(!token)return err("Missing API key. Send Authorization: Bearer <GitHub token>.",401);
 try{
  await gh(token,`/repos/${OWNER}/${REPO}`);
  const {catalog,sha}=await getCatalog(token);catalog.anime=Array.isArray(catalog.anime)?catalog.anime:[];
  if(req.method==="GET"&&p.length===2&&p[1]==="anime")return json({ok:true,anime:catalog.anime});
  if(req.method==="POST"&&p.length===2&&p[1]==="anime"){
   const b=await req.json(),title=String(b.title||"").trim(),id=slug(b.id||b.slug||title);
   if(!title||!id)return err("title and a valid id are required");
   if(catalog.anime.some(a=>a.id===id))return err("Anime id already exists",409);
   const item={id,title,poster:String(b.poster||""),description:String(b.description||""),episodes:[]};
   catalog.anime.push(item);await saveCatalog(token,catalog,sha);return json({ok:true,anime:item},201);
  }
  if(p.length>=3&&p[1]==="anime"){
   const id=decodeURIComponent(p[2]),anime=catalog.anime.find(a=>a.id===id);if(!anime)return err("Anime not found",404);
   if(req.method==="DELETE"&&p.length===3){catalog.anime=catalog.anime.filter(a=>a.id!==id);await saveCatalog(token,catalog,sha);return json({ok:true,deleted:id});}
   if(req.method==="POST"&&p.length===4&&p[3]==="episodes"){
    let season=Math.max(1,Number(req.headers.get("x-season")||1)),episode=Math.max(1,Number(req.headers.get("x-episode")||1));
    const title=req.headers.get("x-episode-title")||("Episode "+episode);
    let url="",fileName="";
    if((req.headers.get("content-type")||"").startsWith("application/json")){
      const b=await req.json();season=Math.max(1,Number(b.season||season));episode=Math.max(1,Number(b.episode||episode));url=String(b.url||"");fileName=String(b.fileName||"");if(!/^https:\/\//i.test(url))return err("A valid HTTPS url is required");if(req.headers.get("x-season")===null&&b.season){}
    }else{
      const size=Number(req.headers.get("content-length")||0);if(size>MAX_UPLOAD)return err("This API upload endpoint supports files up to 90 MiB. Use the StreamPlayer desktop uploader for larger episodes.",413);
      const name=safeName(decodeURIComponent(req.headers.get("x-file-name")||"episode.bin"));fileName=name;
      const rel=await gh(token,`/repos/${OWNER}/${REPO}/releases/tags/${RELEASE_TAG}`);
      const uploadUrl=rel.upload_url.replace(/\{\?.*$/,"")+"?name="+encodeURIComponent(name);
      const up=await fetch(uploadUrl,{method:"POST",headers:{"Authorization":"Bearer "+token,"Content-Type":req.headers.get("content-type")||"application/octet-stream","Accept":"application/vnd.github+json"},body:req.body});
      const asset=await up.json().catch(()=>({}));if(!up.ok)throw new Error(asset.message||"Release upload failed: "+up.status);url=asset.browser_download_url;
    }
    anime.episodes=Array.isArray(anime.episodes)?anime.episodes:[];
    const item={season,episode,title,url,fileName};const old=anime.episodes.find(e=>Number(e.season)===season&&Number(e.episode)===episode);
    if(old)Object.assign(old,item);else anime.episodes.push(item);
    await saveCatalog(token,catalog,sha);return json({ok:true,animeId:id,episode:item},201);
   }
   if(req.method==="DELETE"&&p.length===5&&p[3]==="episodes"){
    const season=Number(p[4]),epNo=Number(u.searchParams.get("episode"));if(!epNo)return err("episode query parameter is required");
    const before=anime.episodes.length;anime.episodes=anime.episodes.filter(e=>!(Number(e.season)===season&&Number(e.episode)===epNo));if(before===anime.episodes.length)return err("Episode not found",404);
    await saveCatalog(token,catalog,sha);return json({ok:true,deleted:{season,episode:epNo}});
   }
  }
  return err("Endpoint not found",404);
 }catch(e){return err(e.message,500)}
}
export default {fetch:handler};
