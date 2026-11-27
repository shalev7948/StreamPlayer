const CATALOG_URL = "https://raw.githubusercontent.com/shalev7948/StreamPlayer/main/data/catalog.json";
const BASE = "https://streamplayer-stremio.example.workers.dev";
const manifest = { id:"com.shalev7948.streamplayer", version:"1.0.0", name:"StreamPlayer Anime", description:"Personal anime catalog", resources:["catalog","meta","stream"], types:["series"], catalogs:[{type:"series",id:"streamplayer-anime",name:"StreamPlayer"}], idPrefixes:["sp:"] };
async function getCatalog(){const r=await fetch(CATALOG_URL,{cf:{cacheTtl:60,cacheEverything:true}});if(!r.ok)throw new Error("catalog unavailable");return r.json()}
function json(data){return new Response(JSON.stringify(data),{headers:{"content-type":"application/json; charset=utf-8","access-control-allow-origin":"*","cache-control":"public, max-age=60"}})}
function slugFromId(id){return decodeURIComponent(id.replace(/^sp:/,""))}
export default {async fetch(request){const u=new URL(request.url);if(request.method==="OPTIONS")return new Response(null,{headers:{"access-control-allow-origin":"*","access-control-allow-methods":"GET, OPTIONS","access-control-allow-headers":"Content-Type"}});try{
if(u.pathname==="/manifest.json")return json(manifest);
const parts=u.pathname.split("/").filter(Boolean);const kind=parts[0],type=parts[1],rawId=decodeURIComponent((parts[2]||"").replace(/\.json$/,""));
const data=await getCatalog();const anime=data.anime||[];
if(kind==="catalog"&&type==="series"&&rawId==="streamplayer-anime")return json({metas:anime.map(a=>({id:"sp:"+a.id,type:"series",name:a.title,poster:a.poster||undefined,description:a.description||undefined}))});
if(kind==="meta"&&type==="series"){const a=anime.find(x=>x.id===slugFromId(rawId));if(!a)return json({meta:null});const seasons=[...new Set((a.episodes||[]).map(e=>e.season))];return json({meta:{id:"sp:"+a.id,type:"series",name:a.title,poster:a.poster||undefined,description:a.description||undefined,videos:(a.episodes||[]).map(e=>({id:"sp:"+a.id+":"+e.season+":"+e.episode,title:e.title||("Episode "+e.episode),season:e.season,episode:e.episode}))}})}
if(kind==="stream"&&type==="series"){const streamParts=rawId.split(":");const slug=streamParts.length===4&&streamParts[0]==="sp"?streamParts[1]:streamParts[0];const season=streamParts.length===4?streamParts[2]:streamParts[1];const episode=streamParts.length===4?streamParts[3]:streamParts[2];const a=anime.find(x=>x.id===slug);const e=a?.episodes?.find(x=>String(x.season)===season&&String(x.episode)===episode);return json({streams:e?[{url:e.url,title:e.title||("Episode "+episode)}]:[]})}
return new Response("Not found",{status:404});
}catch(e){return json({error:e.message})}}};