/**
 * Economics of a step from one setup to another (e.g. Bestand → Szenario).
 *
 * Yearly benefit in year t (t = 0 is the first year):
 *   (less grid import · price · (1 + increase)^t + more feed-in revenue)
 *   · (1 - degradation)^t − running costs
 * The feed-in tariff of a system can change in a given year (end of the
 * EEG), otherwise it stays constant.
 */
import { tariffIn } from './model.js'

/** feed-in revenue in € of a simulation result with the tariffs of a year */
const revenueIn = (result, year) =>
  (result.units || []).reduce(
    (sum, unit) => sum + unit.feedIn * tariffIn(unit, year),
    0,
  )

/** yearly benefit of the step in € for t = 0 … years-1 */
export const yearlyBenefits = (base, next, settings, yearlyCost = 0) => {
  const years = Math.max(1, Math.round(Number(settings.years) || 20))
  const price = (Number(settings.gridPriceCt) || 0) / 100
  const increase = (Number(settings.priceIncreasePercent) || 0) / 100
  const degradation = (Number(settings.degradationPercent) || 0) / 100
  const lessImport = base.gridImport - next.gridImport
  const startYear = Number(settings.startYear) || new Date().getFullYear()
  return Array.from({ length: years }, (_, t) => {
    const aging = (1 - degradation) ** t
    const moreRevenue = next.units
      ? revenueIn(next, startYear + t) - revenueIn(base, startYear + t)
      : next.feedInRevenue - base.feedInRevenue
    return (
      (lessImport * price * (1 + increase) ** t + moreRevenue) * aging -
      yearlyCost
    )
  })
}

/** internal rate of return in % per year, null if there is none */
export const internalRate = (cost, benefits) => {
  if (!(cost > 0)) return null
  const npv = (rate) =>
    benefits.reduce((sum, b, t) => sum + b / (1 + rate) ** (t + 1), -cost)
  let low = -0.99
  let high = 1
  if (npv(low) < 0) return null // never pays back
  if (npv(high) > 0) return 100
  for (let i = 0; i < 80; i++) {
    const mid = (low + high) / 2
    if (npv(mid) > 0) low = mid
    else high = mid
  }
  return ((low + high) / 2) * 100
}

/** years until the cumulative benefit covers the cost, Infinity if never */
export const paybackTime = (cost, benefits) => {
  if (!(cost > 0)) return 0
  let cumulative = 0
  for (let t = 0; t < benefits.length; t++) {
    const next = cumulative + benefits[t]
    if (next >= cost) {
      return t + (benefits[t] > 0 ? (cost - cumulative) / benefits[t] : 0)
    }
    cumulative = next
  }
  return Infinity
}

export const evaluateStep = ({
  base,
  next,
  cost = 0,
  yearlyCost = 0,
  settings,
}) => {
  const benefits = yearlyBenefits(base, next, settings, yearlyCost)
  const total = benefits.reduce((sum, b) => sum + b, 0)
  const price = (Number(settings.gridPriceCt) || 0) / 100
  return {
    cost,
    yearlyCost,
    firstYear: benefits[0],
    lessGridImport: base.gridImport - next.gridImport,
    lessGridImportEur: (base.gridImport - next.gridImport) * price,
    moreFeedIn: next.feedIn - base.feedIn,
    moreRevenue: next.feedInRevenue - base.feedInRevenue,
    moreGeneration: next.generationAc - base.generationAc,
    payback: paybackTime(cost, benefits),
    irr: internalRate(cost, benefits),
    totalGain: total - cost,
    years: benefits.length,
    benefits,
  }
}

/** sort keys for the ranking */
export const RANKINGS = {
  totalGain: {
    label: 'Gesamtgewinn',
    compare: (a, b) => b.totalGain - a.totalGain,
  },
  irr: {
    label: 'Rendite',
    compare: (a, b) => (b.irr ?? -1e9) - (a.irr ?? -1e9),
  },
  payback: {
    label: 'Amortisation',
    compare: (a, b) =>
      (Number.isFinite(a.payback) ? a.payback : 1e9) -
      (Number.isFinite(b.payback) ? b.payback : 1e9),
  },
}
