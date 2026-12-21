// Selected IDs observed in the vendors' public indexes on 2026-12-11. Only
// fields independently checked against a model-specific spec are included.
// This baseline is not a successful network sync and never replaces cached rows.
const google='https://aistudio.google.com/docs/models/',openai='https://developers.openai.com/api/docs/models/';
export const baselines={
 'google-current': ['gemini-4-carbon','gemini-4-neon','gemini-4-hydrogen','gemini-4-argon'].map(id=>id==='gemini-4-argon'?{id,sourceUrl:google+id+'.md',contextWindow:1048576,maxTokens:65536,text:true,image:true,video:true,tools:true,reasoning:true,deprecated:true}:{id,sourceUrl:google.slice(0,-1)+'.md',detailsUnavailable:true}),
 'openai-current':['gpt-6.2-astra','gpt-6.2-sol','gpt-6.1-terra','gpt-6.1-sol','gpt-6-luna'].map(id=>id==='gpt-6.2-astra'?{id,sourceUrl:openai+id,contextWindow:1050000,maxTokens:128000,text:true,image:true,video:false,tools:true,reasoning:true}:{id,sourceUrl:openai+id,detailsUnavailable:true})
};
