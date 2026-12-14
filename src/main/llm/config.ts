import type { Settings } from '../../shared/contract'
import type { LlmConfig } from './router'

export function routerConfig(llm: Settings['llm']): LlmConfig {
  // Tests point this at a local fake server (NM_LLM_OPENROUTER_URL); real use never sets it.
  const url = process.env['NM_LLM_OPENROUTER_URL']
  return {
    enabled: llm.enabled,
    models: llm.models as LlmConfig['models'],
    baseUrls: url ? { openrouter: url } : {}
  }
}
