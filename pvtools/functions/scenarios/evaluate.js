import { evaluateStep } from './economics.js'
import { activeOptionIds, listOptions, resolveSetup } from './model.js'
import { simulateSetup } from './simulate.js'

/**
 * Evaluates a project:
 *   base       Bestand (existing systems only)
 *   current    Bestand + active options (the scenario)
 *   scenario   step Bestand → scenario
 *   contributions  what every active option adds to the scenario
 *   candidates     every option that is not active yet, added to the
 *                  scenario: the possible next steps
 */
export const evaluateProject = ({
  project,
  generation,
  consumption,
  dayTimes,
  regressionDb,
  hourModel,
  onProgress = () => {},
}) => {
  const options = listOptions(project)
  const byId = new Map(options.map((o) => [o.id, o]))
  const active = activeOptionIds(project)
  const settings = project.settings

  const cache = new Map()
  const runs = []
  const simulate = (ids) => {
    const key = [...ids].sort().join(',')
    if (!cache.has(key)) runs.push(key)
    return key
  }

  const sumOf = (ids, field) =>
    ids.reduce((sum, id) => sum + (byId.get(id)?.[field] || 0), 0)

  // plan all runs first, so the progress can be shown
  const baseKey = simulate([])
  const currentKey = simulate(active)
  const contributionPlans = active.map((id) => {
    const removed = [
      id,
      ...active.filter((other) => byId.get(other).requires.includes(id)),
    ]
    const without = active.filter((other) => !removed.includes(other))
    return { id, removed, key: simulate(without) }
  })
  const candidatePlans = options
    .filter((o) => !active.includes(o.id))
    .map((o) => {
      const added = [...o.requires.filter((r) => !active.includes(r)), o.id]
      return { id: o.id, added, key: simulate([...active, ...added]) }
    })

  const unique = [...new Set(runs)]
  unique.forEach((key, i) => {
    onProgress(i, unique.length)
    const ids = key ? key.split(',') : []
    cache.set(
      key,
      simulateSetup({
        setup: resolveSetup(project, ids),
        generation,
        consumption,
        dayTimes,
        settings,
        regressionDb,
        hourModel,
      }),
    )
  })
  onProgress(unique.length, unique.length)

  const base = cache.get(baseKey)
  const current = cache.get(currentKey)
  const name = (ids) => ids.map((id) => byId.get(id).name).join(' + ')

  return {
    base,
    current,
    activeIds: active,
    scenario: active.length
      ? evaluateStep({
          base,
          next: current,
          cost: sumOf(active, 'cost'),
          yearlyCost: sumOf(active, 'yearlyCost'),
          settings,
        })
      : null,
    contributions: contributionPlans.map((plan) => ({
      id: plan.id,
      ids: plan.removed,
      name: name(plan.removed),
      ...evaluateStep({
        base: cache.get(plan.key),
        next: current,
        cost: sumOf(plan.removed, 'cost'),
        yearlyCost: sumOf(plan.removed, 'yearlyCost'),
        settings,
      }),
    })),
    candidates: candidatePlans.map((plan) => ({
      id: plan.id,
      ids: plan.added,
      name: name(plan.added),
      ...evaluateStep({
        base: current,
        next: cache.get(plan.key),
        cost: sumOf(plan.added, 'cost'),
        yearlyCost: sumOf(plan.added, 'yearlyCost'),
        settings,
      }),
    })),
    simulations: unique.length,
  }
}
