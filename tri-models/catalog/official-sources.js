// Public vendor-maintained artifacts. Never execute examples or follow links in them.
const validId = /^[a-z0-9][a-z0-9.-]{0,149}$/
const fail = message => { throw new Error(message) }
const positive = n => Number.isSafeInteger(n) && n > 0
function capacity(row, field, value) {
  if (value == null) return
  if (!positive(value)) fail(`Invalid ${field}`)
  row[field] = value
}

// Recognize only declared wire values. DSH cannot represent ultra or persistent;
// don't silently substitute them for max. Off alone isn't a usable effort map.
export function recordEfforts(row, values, vendor) {
  if (row.reasoning === false) return
  const supported = vendor === 'google' ? ['minimal','low','medium','high'] : ['minimal','low','medium','high','xhigh','max']
  const map = {}
  for (const wire of values) {
    if (typeof wire !== 'string') continue
    const key = vendor === 'google' ? wire.toLowerCase() : wire
    if (supported.includes(key)) map[key] = wire
    else if (vendor === 'openai' && (wire === 'none' || wire === 'off')) map.off = wire
  }
  if (Object.keys(map).some(key => key !== 'off')) {
    row.reasoning = true
    row.reasoningEfforts = map
  }
}

export function effortList(list) {
  // Reject prose and ranges rather than extracting incidental words like 'high'.
  if (list.length > 512) return []
  const items = list.replace(/[`*]/g,'').trim().replace(/\.$/,'').split(/\s*(?:,\s*(?:(?:and|or)\s+)?|\/|\band\b|\bor\b)\s*/i)
  return items.every(value => /^[a-z][a-z_-]*$/i.test(value)) ? items : []
}

function codex(text) {
  const { models } = JSON.parse(text)
  return models.filter(m => m.supported_in_api === true).map(m => {
    const row = { id: m.slug }
    // Codex's default operating window, not its optional expanded/custom window.
    capacity(row, 'contextWindow', m.context_window)
    if (Array.isArray(m.input_modalities) && m.input_modalities.length && m.input_modalities.every(x => typeof x === 'string')) {
      for (const type of ['text', 'image', 'video']) row[type] = m.input_modalities.includes(type)
    }
    if (Array.isArray(m.supported_reasoning_levels)) {
      const levels = m.supported_reasoning_levels.map(l => l?.effort)
      if (levels.includes('ultra') || levels.includes('persistent')) row.reasoning = true
      recordEfforts(row, levels, 'openai')
    }
    if (m.supports_parallel_tool_calls === true) row.tools = true
    return row
  })
}

function tokenCount(str) {
  const m = /^(\d+(?:\.\d+)?)\s*([KM]?)$/i.exec(str.replaceAll(',', ''))
  return m ? Number(m[1]) * ({ K: 1e3, M: 1e6 }[m[2].toUpperCase()] || 1) : undefined
}
function claude(text) {
  const lines = text.split(/\r?\n/)
  const start = lines.findIndex(s => /^## Current Models\b/i.test(s))
  const header = lines.findIndex((s,i) => i > start && /^\|\s*Friendly Name\s*\|/i.test(s))
  if (start < 0 || header < 0 || lines.slice(start+1,header).some(s => /^#/.test(s))) fail('Missing current Claude catalog')
  const cells = line => line.split('|').slice(1,-1).map(s => s.trim())
  const cols = cells(lines[header])
  const positions = [/^Alias\b/i,/^Full ID$/i,/^Context$/i,/^Max Output$/i].map(re => cols.findIndex(c => re.test(c)))
  if (positions.includes(-1)) fail('Unrecognized Claude table')
  const rows = [], byTitle = new Map()
  for (let i=header+2; i<lines.length && lines[i].startsWith('|'); i++) {
    const values = cells(lines[i]); if (values.length !== cols.length) fail('Incomplete Claude row')
    const [alias,full,ctx,out] = positions.map(p => values[p]); const ids = [alias,full].filter(s => s !== '-').map(s => /^`(claude-[a-z0-9.-]+)`$/.exec(s)?.[1])
    if (!ids.length || ids.some(id => !id)) fail('Unrecognized Claude model ID')
    for (const id of new Set(ids)) {
      const row = { id }; capacity(row,'contextWindow',tokenCount(ctx)); capacity(row,'maxTokens',tokenCount(out)); rows.push(row)
      if (!byTitle.has(values[0])) byTitle.set(values[0],[])
      byTitle.get(values[0]).push(row)
    }
  }
  // The catalog includes a *single-model* example response, with JSON elisions.
  // Match exact capability members, never descriptions or the generic Python examples.
  const example = /### Raw HTTP\s+[\s\S]*?```json\s+([^`]+)```/i.exec(text)?.[1]
  const exampleId = example?.match(/^\s*"id":\s*"(claude-[a-z0-9.-]+)"/m)?.[1]
  const row = rows.find(r => r.id === exampleId)
  if (row) for (const [key,field] of [['image_input','image'],['thinking','reasoning']]) {
    const flag = example.match(new RegExp(`^\\s*"${key}"\\s*:\\s*\\{\\s*"supported"\\s*:\\s*(true|false)\\b`, 'm'))?.[1]
    if (flag) row[field] = flag === 'true'
  }
  if (row) {
    // Keep only explicitly supported members; never interpolate an ellipsis.
    let effort
    try { effort = JSON.parse(example.replace(/,\s*\.\.\.(?=\s*[,}])/g,'')).capabilities?.effort } catch { /* incomplete example */ }
    if (effort?.supported === true) recordEfforts(row,Object.keys(effort).filter(k=>effort[k]?.supported === true),'anthropic')
  }
  for (const line of lines) {
    const match = /^- \*\*([^*]+)\*\* - .*?`effort` supports ((?:`[a-z]+`\/)*`[a-z]+`)\./.exec(line)
    if (match) for (const model of byTitle.get(match[1]) || []) recordEfforts(model,effortList(match[2]),'anthropic')
  }
  return rows
}

const joined = x => Array.isArray(x) ? x.join('') : typeof x === 'string' ? x : ''
function codeCells(text) { return JSON.parse(text).cells.filter(c => c.cell_type === 'code') }
function stdout(cell) { return cell.outputs.filter(o => o.name === 'stdout').map(o => joined(o.text)).join('') }
function gemini(text) {
  const cell = codeCells(text).find(c => /generativelanguage\.googleapis\.com\/v1beta\/models\?/.test(joined(c.source)))
  if (!cell) fail('Missing Gemini model list example')
  return JSON.parse(stdout(cell)).models.filter(m => m.supportedGenerationMethods?.includes('generateContent')).map(m => {
    if (!m.name?.startsWith('models/')) fail('Invalid Gemini model name')
    const row = {id:m.name.slice(7)}; capacity(row,'contextWindow',m.inputTokenLimit); capacity(row,'maxTokens',m.outputTokenLimit)
    if (typeof m.thinking === 'boolean') row.reasoning = m.thinking
    if (Array.isArray(m.supportedThinkingLevels)) recordEfforts(row,m.supportedThinkingLevels,'google')
    return row
  })
}

// These notebooks are published examples, not live inference/API requests. Bind only
// the assigned model (never dropdown choices) to a matching call AND recorded result.
function exampleCapability(field) {
  return text => {
    let id
    for (const cell of codeCells(text)) {
      const code = joined(cell.source)
      if (/^MODEL_ID\s*=/m.test(code)) id = code.match(/^MODEL_ID\s*=\s*["'](gemini-[a-z0-9.-]+)["']\s*(?:#.*)?$/m)?.[1]
      if (!id || !/\bmodel\s*=\s*MODEL_ID\b/.test(code) || cell.outputs.some(o => o.output_type === 'error')) continue
      if (field === 'tools' && /\btools\s*=/.test(code) && /^Model wants to call: \w+\(/m.test(stdout(cell))) return [{id, tools:true}]
      if (field === 'image' && /mime_type\s*=\s*["']image\//.test(code) && /^Prompt with image tokens: [1-9]\d*/m.test(stdout(cell))) return [{id, image:true}]
      if (field === 'video' && /input\s*=\s*\[[\s\S]*?["']type["']\s*:\s*["']video["']/.test(code) && cell.outputs.some(o => joined(o.data?.['text/markdown']).trim())) return [{id, video:true}]
    }
    fail(`Missing Gemini ${field} example`)
  }
}

async function boundedText(response) {
  const reader = response.body.getReader(), decoder = new TextDecoder(); let size=0, text=''
  try {
    while (true) {
      const {value,done} = await reader.read(); if (done) break
      size += value.byteLength
      if (size > 4*1024*1024) { await reader.cancel(); fail('Official source exceeds size limit') }
      text += decoder.decode(value,{stream:true})
    }
    return text + decoder.decode()
  } finally { reader.releaseLock() }
}
function source(id,label,repo,path,parse) {
  const url = `https://github.com/${repo}/blob/main/${path}`
  const endpoint = `https://api.github.com/repos/${repo}/contents/${path}?ref=main`
  return {id,label,url,async load(signal) {
    const timeout = AbortSignal.timeout(20000)
    const options = {signal:signal ? AbortSignal.any([signal,timeout]) : timeout,credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',headers:{Accept:'application/vnd.github.raw+json'}}
    let body
    // Anonymous GitHub API quotas can be shared by many hosts. The raw URL
    // addresses the exact same vendor, branch and file, with no API quota.
    async function download(url) {
      const resp = await fetch(url, options)
      if (!resp.ok) { await resp.body?.cancel(); fail(`${label}: HTTP ${resp.status}`) }
      return boundedText(resp)
    }
    try { body = await download(endpoint) }
    catch { body = await download(`https://raw.githubusercontent.com/${repo}/main/${path}`) }
    const rows = parse(body), seen = new Set()
    if (!rows.length) fail(`${label}: no supported model data`)
    return rows.map(row => {
      if (typeof row.id !== 'string' || !validId.test(row.id) || seen.has(row.id) || Object.keys(row).length < 2) fail(`${label}: invalid or incomplete model row`)
      seen.add(row.id); return {...row, sourceUrl:url}
    })
  }}
}
const cookbook = 'google-gemini/cookbook'
export const sources = [
  source('openai','OpenAI · Codex catalog','openai/codex','codex-rs/models-manager/models.json',codex),
  source('anthropic','Anthropic · Claude API catalog','anthropics/skills','skills/claude-api/shared/models.md',claude),
  source('google','Google · Models REST (cookbook snapshot)',cookbook,'quickstarts/rest/Models_REST.ipynb',gemini),
  ...[['video','Video_understanding'],['image','Counting_Tokens'],['tools','Function_calling']].map(([field,name]) =>
    source(`google-${field}`,`Google · ${name} (cookbook example)`,cookbook,`quickstarts/${name}.ipynb`,exampleCapability(field)))
]
