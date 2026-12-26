// Only the desktop host chooses model IDs. A task can opt in to its light
// tier but cannot pass flags or pick a provider, account or model name.
export function modelsFor(name) {
  if (!['codex', 'gemini'].includes(name)) return
  const configured = (key) => {
    const id = process.env['AIHOOK_' + name.toUpperCase() + key]
    if (!id) return
    if (
      !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,85}$/.test(id) ||
      (name === 'gemini' && !/^gemini-[a-z0-9][a-z0-9.-]{0,78}$/.test(id))
    )
      throw new Error(name === 'gemini' ? 'Gemini CLI 模型名称无效' : 'Codex CLI 模型名称无效')
    return id
  }
  return { standard: configured('_MODEL'), light: configured('_LIGHT_MODEL') }
}

export function lightModels() {
  const choices = {}
  for (const name of ['codex', 'gemini']) {
    try {
      const model = modelsFor(name).light
      if (model) choices[name] = model
    } catch {
      /* Surface invalid configuration when this CLI is selected. */
    }
  }
  return choices
}

export function routeFor(models, stage, tiered) {
  if (!models) return
  const light = tiered && models.light && stage === 'brainstorm'
  return { tier: light ? 'light' : 'standard', model: light ? models.light : models.standard }
}
