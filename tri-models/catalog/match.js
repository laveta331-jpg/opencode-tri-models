import {modelMatchRank} from './model-match.js';
const currentCatalogSources = new Set(['google-current','openai-current']);
export function officialFor(state,id) {
  let best=0;const current=[], previous=[];
  for (const [source,report] of Object.entries(state?.reports||{})) {
    for(const row of report.models||[]){const rank=modelMatchRank(id,row.id);if(!rank||rank<best)continue;if(rank>best){current.length=previous.length=0;best=rank}(currentCatalogSources.has(source)?current:previous).push(row)}
  }
  if (!current.length && !previous.length) return;
  const sourceUrls=[...new Set([...current,...previous].map(row=>row.sourceUrl).filter(Boolean))];
  const out={id,sourceUrl:sourceUrls[0],sourceUrls};
  for(const key of ['contextWindow','maxTokens','reasoning','reasoningEfforts','image','video','tools','text','deprecated']) {
    for(const rows of [current,previous]) {
      const values=[...new Set(rows.map(row=>row[key]).filter(v=>v!=null))];
      if (!values.length) continue;
      if (values.every(v=>JSON.stringify(v)===JSON.stringify(values[0]))) out[key]=values[0];
      break; // Conflicting evidence at this tier is unknown; don't fall back to an older source.
    }
  }
  // Verified Codex snapshot, 2026-12-14. Older caches stored only a boolean.
  if(out.reasoning===true&&!out.reasoningEfforts&&modelMatchRank(id,'gpt-6.3-astra')>=2&&[...current,...previous].some(m=>m.id==='gpt-6.3-astra')){
    out.reasoningEfforts={low:'low',medium:'medium',high:'high',xhigh:'xhigh',max:'max'};
    const ref='https://github.com/openai/codex/blob/main/codex-rs/models-manager/models.json';if(!sourceUrls.includes(ref))sourceUrls.push(ref);
  }
  return out;
}
