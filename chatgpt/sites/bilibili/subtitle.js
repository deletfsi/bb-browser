/* @meta
{
  "name":"bilibili/subtitle",
  "description":"读取 B 站指定分 P 的带时间戳字幕 (subtitles, timestamps, nextOffset)。",
  "domain":"www.bilibili.com",
  "args":{
    "bvid":{"required":true,"description":"BV identifier"},
    "page":{"required":false,"description":"Video part, starting at 1"},
    "offset":{"required":false,"description":"First cue, starting at 0"},
    "limit":{"required":false,"description":"Number of cues, between 1 and 120"}
  },
  "capabilities":["network"],
  "readOnly":true,
  "example":"bb-browser site bilibili/subtitle BV1sM4y1x7of 1 0 80"
}
*/

async function(args) {
  const pos = args._positional || [];
  const bvid = String(args.bvid ?? pos[0] ?? '');
  const page = Number(args.page ?? pos[1] ?? 1);
  const offset = Number(args.offset ?? pos[2] ?? 0);
  const limit = Number(args.limit ?? pos[3] ?? 80);
  if (!/^BV[A-Za-z0-9]{10}$/.test(bvid) ||
      ![page,offset,limit].every(Number.isSafeInteger) ||
      page<1 || page>1000 || offset<0 || offset>999999 || limit<1 || limit>120)
    return {error:true,reason:'invalid_arguments'};
  let stage = 'video';
  const info = {bvid,page,url:'https://www.bilibili.com/video/'+bvid+'?p='+page};
  const fail = (reason,code) => ({...info,ok:false,stage,reason,code});
  async function api(path) {
    const r = await fetch('https://api.bilibili.com'+path,
      {credentials:'include',redirect:'error',signal:AbortSignal.timeout(14000)});
    if (!r.ok) return {code:r.status};
    return await r.json();
  }
  try {
    const v = await api('/x/web-interface/view?bvid='+bvid);
    if (v.code!==0 || !v.data) return fail('video_unavailable',v.code);
    const data=v.data, part=data.pages?.[page-1];
    info.title = data.title; info.pageCount=data.pages?.length;
    if (data.bvid!==bvid || !part || !Number.isSafeInteger(part.cid) || !Number.isSafeInteger(data.aid))
      return fail('invalid_part');
    info.part=part.part; info.duration=part.duration;
    stage='tracks';
    const c = await api('/x/player/wbi/v2?bvid='+bvid+'&cid='+part.cid);
    if (c.code!==0 || !c.data) return fail('player_unavailable',c.code);
    const player=c.data;
    if ((player.cid && Number(player.cid)!==part.cid) || (player.aid && Number(player.aid)!==data.aid))
      return fail('part_mismatch');
    info.needLogin=!!player.need_login_subtitle;
    const list = Array.isArray(player.subtitle?.subtitles) ? player.subtitle.subtitles : [];
    info.tracks=list.map(t=>t.lan);
    const available=list.filter(t=>t.subtitle_url);
    if (!available.length) return fail(info.needLogin?'login_required':list.length?'track_url_missing':'no_tracks');
    const pref=['zh-CN','zh-Hans','zh','ai-zh','zh-TW','zh-Hant','en','ai-en'];
    const track=pref.map(lan=>available.find(t=>t.lan===lan)).find(Boolean) || available[0];
    info.language=track.lan_doc; info.lan=track.lan;
    stage='cues';
    const url=new URL(track.subtitle_url,'https://www.bilibili.com/');
    if (url.protocol!=='https:' || url.port || url.username || url.password ||
        !['aisubtitle.hdslb.com','i0.hdslb.com','i1.hdslb.com','i2.hdslb.com','subtitle.bilibili.com','subtitle.hdslb.com'].includes(url.hostname) ||
        !/^\/bfs\/(ai_subtitle|subtitle)\//.test(url.pathname)) return fail('unsupported_subtitle_source');
    if (track.lan?.startsWith('ai-') || url.pathname.includes('/ai_subtitle/')) {
      info.partVerified = url.pathname.includes(String(part.cid));
      if (!info.partVerified) return fail('subtitle_part_mismatch');
    }
    const response=await fetch(url.href,{credentials:'omit',redirect:'error',signal:AbortSignal.timeout(17000)});
    if (!response.ok) return fail('download_failed',response.status);
    const body=(await response.json()).body;
    if (!Array.isArray(body)) return fail('unexpected_response');
    const cues=body.filter(x=>typeof x.content==='string' && x.content.trim() && Number.isFinite(x.from) && Number.isFinite(x.to) && x.from>=0 && x.to>=x.from);
    if (!cues.length) return fail('empty_cues');
    info.firstStart=cues[0].from;
    info.lastEnd=cues[cues.length-1].to;
    info.total=cues.length;
    if (part.duration && info.lastEnd > part.duration+Math.max(12,part.duration*.04))
      return fail('timestamps_out_of_range');
    if (part.duration && part.duration-info.lastEnd>Math.max(25,part.duration*.1))
      info.warning='early_end_check_before_summarizing';
    if (cues.some((x,i)=>i && x.from<cues[i-1].from)) return fail('out_of_order');
    const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(cues.map(c=>c.content).join('\n')));
    info.trackHash=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('').slice(0,16);
    const segments=cues.slice(offset,offset+limit).map(({from,to,content})=>({from,to,content}));
    return {...info,ok:true,characters:cues.reduce((n,x)=>n+x.content.length,0),offset,nextOffset:offset+limit<cues.length?offset+limit:null,segments};
  } catch (e) {
    return fail(e.name==='TimeoutError'?'timeout':e.name==='SyntaxError'?'invalid_response':'network_failure');
  }
}
