# TraceOne Codex 48-pair snapshot

Upstream: [wangchao0708/TraceOne](https://github.com/wangchao0708/TraceOne/tree/b0e0649a5032902d3656e17bc3977d5412bade2d), release `codex-astra63-v1`.
Included upstream files are unmodified. The host uses only the local `preparePairs48`
and `identifyCodex` exports. The full pairs48 data supersedes the browser-only
split data. The public JSONL replay is for offline regression tests, not inference.
Runtime files are verified against the pinned manifest before the probe is exposed.

TraceOne © 2026 TraceOne contributors ([MIT](LICENSE)). ModelTrace © 2026
xqy2006 ([MIT](third_party/ModelTrace-LICENSE)). The prompt uses categories adapted
by TraceOne from [Tapan Parikh, Table 2](https://arxiv.org/abs/2610.28272v1)
([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)); see [NOTICE](third_party/NOTICE.md).

These labels represent requested Codex routes under Low reasoning, not verified
server weights. Other clients and settings may shift responses. Local DSH label
normalization and cautious comparison for closely related routes are outside
the upstream classifier. No similarity score is interpreted as a probability.
