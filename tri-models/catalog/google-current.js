import {effortList,recordEfforts} from './official-sources.js'
// Anonymous, vendor-published documentation; do not execute markup or sample code.
const origin = 'https://aistudio.google.com'
const url = `${origin}/docs/models.md`
const idPattern = /^[a-z0-9][a-z0-9.-]{0,149}$/
const clean = value => value.trim().replace(/^[*`\s]+|[*`\s]+$/g, '')
function tables(text) {
  const result = []
  // AI Studio now wraps Markdown cells in HTML, including <th> in data rows.
  for (const [,body] of text.matchAll(/<table\b[^>]*>([\s\S]*?)<\/table>/gi)) {
    const rows=[]
    for (const [,tr] of body.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
      const cells=Array.from(tr.matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi),m=>m[1].trim())
      if(cells.length)rows.push(cells)
    }
    if(rows.length)result.push(rows)
  }
  for (const [, body] of text.matchAll(/\{%\s*table\b[^%]*%\}([\s\S]*?)\{%\s*\/table\s*%\}/gi)) {
    result.push(body.split(/^\s*---\s*$/m).map(row => row.trim().split(/^\s*[*-]\s+/m).map(x => x.trim()).filter(Boolean)))
  }
  for (const [body] of text.matchAll(/(?:^\s*\|[^\n]+\|[ \t]*$\n?){2,}/gm)) {
    result.push(body.trim().split('\n').map(row => row.trim().slice(1,-1).split('|').map(x=>x.trim())).filter(row=>!row.every(x=>/^:?-+:?$/.test(x))))
  }
  return result
}

export function parseGoogleIndex(markdown) {
  const models = new Map()
  const text = markdown.replace(/\r/g,'').replace(/^```[^\n]*\n[\s\S]*?^```[^\n]*$/gm,'')
  for (const section of text.split(/(?=^##\s)/m)) {
    if (/^##\s+(?:previous|retired|shut down) models\b/i.test(section)) continue
    for (const [headers,...rows] of tables(section)) {
      const names = headers.map(x=>clean(x).toLowerCase()), index = names.indexOf('endpoint'), name = names.indexOf('model')
      if (index < 0 || name < 0) continue
      for (const row of rows) {
        const title = row[name] || '', ids = (row[index] || '').trim().split(/\s+/).map(clean)
        if (/\bshut down\b/i.test(title) || !ids.every(id=>idPattern.test(id))) continue
        // Only a constrained official model-doc slug may result in an additional request.
        const slug = title.match(/\]\((?:https:\/\/aistudio\.google\.com)?\/docs\/models\/([a-z0-9][a-z0-9.-]{0,149})\)/)?.[1]
        for (const id of ids) if (!models.has(id)) models.set(id,{id,slug,...(/\bdeprecated\b/i.test(title)?{deprecated:true}:{})})
      }
    }
  }
  if (!models.size || models.size > 250) throw Error('Google: unrecognized model catalog')
  return [...models.values()]
}

export function parseGoogleSpec(markdown,id) {
  for (const [headers,...rows] of tables(markdown.replace(/\r/g,''))) {
    if (clean(headers[0]||'').toLowerCase() !== 'property') continue
    const props = new Map(rows.map(([key,value])=>[clean((key||'').replace(/\{%[\s\S]*?%\}/g,'').replace(/\[\[\*\]\]\([^)]*\)/g,'' )).toLowerCase(),value||'']))
    const code = props.get('model code') || props.get('agent code') || ''
    if (clean(code.replace(/^\*\*(?:Gemini|Interactions) API\*\*\s*/i,'')) !== id) continue
    const fields = {}, limits = props.get('token limits') || props.get('limits') || '', capabilities = props.get('capabilities') || ''
    for (const [field,re] of [['contextWindow',/\*\*(?:Context window(?: \([^)]*\))?|Input context window|Input token limit)\*\*\s*([\d,]+)\b/i],['maxTokens',/\*\*(?:Max output|Output token limit)\*\*\s*([\d,]+)\b/i]]) {
      const n = Number(limits.match(re)?.[1].replaceAll(',','')); if (Number.isSafeInteger(n) && n>0) fields[field]=n
    }
    const inputs = props.get('supported data types')?.match(/\*\*Inputs?\*\*\s*([^\n*]+)/i)?.[1]
    if (inputs) for (const f of ['text','image','video']) { if (new RegExp(`\\b${f}s?\\b`,'i').test(inputs)) fields[f]=true }
    for (const [field,label] of [['tools','Function calling'],['reasoning','Thinking']]) {
      const flag = capabilities.match(new RegExp(`\\[\\*\\*${label}\\*\\*\\]\\([^)]*\\)\\s*\\{%\\s*badge\\b[^%]*?\\btype=["'](supported|not-supported)["']`,'i'))?.[1]
      const status=flag || capabilities.match(new RegExp(`\\[\\*\\*${label}\\*\\*\\]\\([^)]*\\)\\s*(supported|not-supported)\\b`,'i'))?.[1]
      if (status) fields[field] = status.toLowerCase()==='supported'
    }
    const levels = props.get('thinking levels') || props.get('supported thinking levels') || capabilities.match(/^[ \t]*\*\*(?:Supported )?Thinking levels\*\*:?\s*([^\n]+)/im)?.[1]
    if (levels) recordEfforts(fields,effortList(levels),'google')
    return fields
  }
  return {}
}

async function getMarkdown(endpoint,signal) {
  const timeout = AbortSignal.timeout(7000)
  const response = await fetch(endpoint,{signal:signal ? AbortSignal.any([signal,timeout]) : timeout,redirect:'error',credentials:'omit',referrerPolicy:'no-referrer',headers:{Accept:'text/markdown'}})
  if (!response.ok) { await response.body?.cancel(); throw Error(`Google: HTTP ${response.status}`) }
  const decoder = new TextDecoder(); let text='',bytes=0
  for await (const chunk of response.body) {
    if ((bytes+=chunk.byteLength)>1024*1024) throw Error('Google: oversized document')
    text+=decoder.decode(chunk,{stream:true})
  }
  return text+decoder.decode()
}
export const googleCurrentSource = {id:'google-current',label:'Google · Gemini API 官方模型目录',url,async load(signal) {
  const models = parseGoogleIndex(await getMarkdown(url,signal)), result = models.map(({slug,...row})=>({...row,sourceUrl:url,detailsUnavailable:true}))
  let next=0
  await Promise.all(Array.from({length:Math.min(8,models.length)},async()=>{
    while (next<models.length) {
      if(signal?.aborted) break
      const i=next++, {id,slug}=models[i]; if (!slug) continue
      const detail=`${origin}/docs/models/${slug}.md`
      try {
        const fields=parseGoogleSpec(await getMarkdown(detail,signal),id)
        if (Object.keys(fields).length) result[i]={id,...(models[i].deprecated?{deprecated:true}:{}),...fields,sourceUrl:detail}
      } catch { /* Missing details are filled from the last successful snapshot. */ }
    }
  }))
  if (!result.some(r=>r.sourceUrl!==url)) throw Error('Google: no verifiable model specifications')
  return result
}}
