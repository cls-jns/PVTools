import { energyFlow } from '../energyFlow.js'
import { orientationKey, tariffIn } from './model.js'

/**
 * Simulates one year for a setup of several PV systems (resolveSetup).
 *
 * Simplifications (shown on the page under "Annahmen"):
 * - Every system's modules are clipped by its own inverter (AC power).
 * - Behind the grid connection all systems work together: the PV power of all
 *   systems covers the consumption first, the surplus charges the batteries
 *   (as one shared battery with the sum of capacities and powers), the rest
 *   is fed in. This is how batteries that control on the grid meter behave.
 * - The feed-in is split between the systems (and extensions with their own
 *   tariff) by their share of the PV power in that hour. A feed-in limit of a
 *   system curtails its share above the limit.
 * - A system with batteryMode 'own' has a battery that only stores the
 *   surplus of its own system and then covers what would come from the grid.
 * - The hour itself is calculated with the selected hour model of PVTools
 *   (load distribution within the hour, inverter efficiency, battery losses).
 *
 * @param {Object}   params
 * @param {Array}    params.setup        systems from resolveSetup
 * @param {Object}   params.generation   orientationKey → Float64Array, Wh per hour for 1 kWp
 * @param {Array}    params.consumption  Wh per hour, same order as generation
 * @param {Array}    params.dayTimes     'YYYYMMDD:HH' per hour
 * @param {Object}   params.settings     project settings
 * @param {Object}   params.regressionDb load distributions
 * @param {string}   [params.hourModel]
 */
export const simulateSetup = ({
  setup,
  generation,
  consumption,
  dayTimes,
  settings,
  regressionDb,
  hourModel,
  hourly = false, // also return the values of every hour (for the export)
}) => {
  const hours = consumption.length
  const units = setup.flatMap((system) =>
    system.units.map((unit) => ({ ...unit, systemId: system.id })),
  )
  // DC generation per unit and hour
  const unitDc = units.map((unit) => {
    const series = new Float64Array(hours)
    for (const roof of unit.roofs) {
      const kwp = Number(roof.kwp) || 0
      const base = generation[orientationKey(roof)]
      if (!kwp || !base) continue
      for (let h = 0; h < hours; h++) series[h] += base[h] * kwp
    }
    return series
  })
  const unitsOf = setup.map((system) =>
    units
      .map((unit, i) => (unit.systemId === system.id ? i : -1))
      .filter((i) => i >= 0),
  )

  // batteries that control on the grid meter work as one shared battery,
  // a battery with batteryMode 'own' only stores the surplus of its system
  const isOwn = (s) => s.batteryMode === 'own' && s.batteryWh > 0
  const shared = setup.filter((s) => !isOwn(s))
  const batteryWh = shared.reduce((sum, s) => sum + s.batteryWh, 0)
  const withBattery = batteryWh > 0
  const unlimitedBatteryPower = shared.some(
    (s) => s.batteryWh > 0 && !(s.batteryPowerW > 0),
  )
  const batteryPowerW = unlimitedBatteryPower
    ? 0
    : shared.reduce(
        (sum, s) => sum + (s.batteryWh > 0 ? s.batteryPowerW : 0),
        0,
      )
  const totalBatteryWh = setup.reduce((sum, s) => sum + s.batteryWh, 0)
  const socMinPercent = (Number(settings.batterySocMinPercent) || 0) / 100
  const own = setup.map((s) =>
    isOwn(s)
      ? {
          capacity: s.batteryWh,
          min: s.batteryWh * socMinPercent,
          power: s.batteryPowerW > 0 ? s.batteryPowerW : Infinity,
          soc: s.batteryWh * socMinPercent,
        }
      : null,
  )
  // inverter power of all systems, a system without limit counts with its peak power
  const inverterSum = setup.reduce(
    (sum, s, i) =>
      sum +
      (s.inverterW > 0
        ? s.inverterW
        : unitsOf[i].reduce(
            (p, u) =>
              p + units[u].roofs.reduce((r, roof) => r + roof.kwp * 1000, 0),
            0,
          )),
    0,
  )
  const efficiency = (Number(settings.batteryEfficiencyPercent) || 100) / 100
  const capacity = withBattery ? batteryWh : 1
  const socMin = withBattery ? batteryWh * socMinPercent : 1
  const gridLimit =
    Number(settings.gridFeedInLimitKw) > 0
      ? Number(settings.gridFeedInLimitKw) * 1000
      : undefined

  const totals = {
    generationDc: 0,
    generationAc: 0,
    consumption: 0,
    selfUsed: 0,
    selfUsedBattery: 0,
    gridImport: 0,
    feedIn: 0,
    curtailed: 0,
    clipped: 0,
    losses: 0,
    batteryDischarge: 0,
  }
  const unitFeedIn = new Float64Array(units.length)
  const unitGeneration = new Float64Array(units.length)
  const monthly = Array.from({ length: 12 }, () => ({
    generation: 0,
    consumption: 0,
    selfUsed: 0,
    gridImport: 0,
    feedIn: 0,
  }))
  const acShare = new Float64Array(units.length)
  const systemAcs = new Float64Array(setup.length)

  const HOURLY_KEYS = [
    'generationAc',
    'clipped',
    'selfUsed',
    'selfUsedBattery',
    'gridImport',
    'feedIn',
    'curtailed',
    'losses',
    'batterySoc',
  ]
  const perHour = hourly
    ? Object.fromEntries(HOURLY_KEYS.map((k) => [k, new Float64Array(hours)]))
    : null

  let soc = socMin
  for (let h = 0; h < hours; h++) {
    let ac = 0
    let dcAll = 0
    let hourClipped = 0
    acShare.fill(0)
    setup.forEach((system, s) => {
      let dc = 0
      for (const u of unitsOf[s]) dc += unitDc[u][h]
      dcAll += dc
      const systemAc =
        system.inverterW > 0 ? Math.min(dc, system.inverterW) : dc
      totals.clipped += dc - systemAc
      hourClipped += dc - systemAc
      systemAcs[s] = systemAc
      ac += systemAc
      if (dc > 0)
        for (const u of unitsOf[s]) acShare[u] = (systemAc * unitDc[u][h]) / dc
    })
    for (let u = 0; u < units.length; u++) unitGeneration[u] += acShare[u]

    const flow = energyFlow({
      energyGeneration: ac,
      energyConsumption: consumption[h],
      batterySoc: soc,
      batterySocMax: capacity,
      batterySocMin: socMin,
      batteryLoadEfficiency: efficiency,
      batteryUnloadEfficiency: efficiency,
      maxPowerGenerationInverter: inverterSum > 0 ? inverterSum : undefined,
      maxPowerGenerationBattery: batteryPowerW > 0 ? batteryPowerW : undefined,
      maxPowerLoadBattery: batteryPowerW > 0 ? batteryPowerW : undefined,
      regressionDb,
      hourModel,
    })
    soc = flow.newBatterySoc

    // the surplus of every system (by its share of the PV power): first into
    // its own battery (if any), then fed in up to the limits
    const surplus = flow.feedInEnergyGrid + flow.missedFeedInPowerGrid
    let losses = flow.losses
    let curtailed = 0
    let discharged = flow.batteryDischarge
    const fed = setup.map((system, s) => {
      let rest = ac > 0 ? (surplus * systemAcs[s]) / ac : 0
      const battery = own[s]
      if (battery && rest > 0) {
        const charge = Math.min(
          rest,
          battery.power,
          Math.max(0, (battery.capacity - battery.soc) / efficiency),
        )
        battery.soc += charge * efficiency
        losses += charge * (1 - efficiency)
        rest -= charge
      }
      const allowed =
        system.feedInLimitW > 0 ? Math.min(rest, system.feedInLimitW) : rest
      curtailed += rest - allowed
      return allowed
    })
    let feedIn = fed.reduce((sum, value) => sum + value, 0)
    if (gridLimit !== undefined && feedIn > gridLimit) {
      const factor = feedIn > 0 ? gridLimit / feedIn : 0
      curtailed += feedIn - gridLimit
      feedIn = gridLimit
      fed.forEach((value, s) => (fed[s] = value * factor))
    }
    setup.forEach((system, s) => {
      if (!(systemAcs[s] > 0)) return
      for (const u of unitsOf[s])
        unitFeedIn[u] += (fed[s] * acShare[u]) / systemAcs[s]
    })

    // own batteries cover what still comes from the grid
    let gridImport = flow.gridUsedEnergy
    let selfUsed = flow.selfUsedEnergy
    let selfUsedBattery = flow.selfUsedEnergyBattery
    for (const battery of own) {
      if (!battery || gridImport <= 0) continue
      const deliver = Math.min(
        gridImport,
        battery.power,
        Math.max(0, (battery.soc - battery.min) * efficiency),
      )
      battery.soc -= deliver / efficiency
      losses += deliver / efficiency - deliver
      discharged += deliver / efficiency
      gridImport -= deliver
      selfUsed += deliver
      selfUsedBattery += deliver
    }

    const month = Number(dayTimes[h].slice(4, 6)) - 1
    totals.generationDc += dcAll
    totals.generationAc += ac
    totals.consumption += consumption[h]
    totals.selfUsed += selfUsed
    totals.selfUsedBattery += selfUsedBattery
    totals.gridImport += gridImport
    totals.feedIn += feedIn
    totals.curtailed += curtailed
    totals.losses += losses
    totals.batteryDischarge += discharged
    monthly[month].generation += ac
    monthly[month].consumption += consumption[h]
    monthly[month].selfUsed += selfUsed
    monthly[month].gridImport += gridImport
    monthly[month].feedIn += feedIn
    if (perHour) {
      perHour.generationAc[h] = ac
      perHour.clipped[h] = hourClipped
      perHour.selfUsed[h] = selfUsed
      perHour.selfUsedBattery[h] = selfUsedBattery
      perHour.gridImport[h] = gridImport
      perHour.feedIn[h] = feedIn
      perHour.curtailed[h] = curtailed
      perHour.losses[h] = losses
      perHour.batterySoc[h] =
        (withBattery ? soc : 0) +
        own.reduce((sum, battery) => sum + (battery ? battery.soc : 0), 0)
    }
  }

  const kwh = (wh) => wh / 1000
  const unitResults = units.map((unit, u) => ({
    id: unit.id,
    name: unit.name,
    systemId: unit.systemId,
    tariff: unit.tariff,
    tariffAfter: unit.tariffAfter,
    changeYear: unit.changeYear,
    generation: kwh(unitGeneration[u]),
    feedIn: kwh(unitFeedIn[u]),
    revenue: kwh(unitFeedIn[u]) * tariffIn(unit, settings.startYear),
  }))
  const result = Object.fromEntries(
    Object.entries(totals).map(([key, value]) => [key, kwh(value)]),
  )
  return {
    ...result,
    feedInRevenue: unitResults.reduce((sum, u) => sum + u.revenue, 0),
    selfSufficiency:
      result.consumption > 0 ? (result.selfUsed / result.consumption) * 100 : 0,
    selfUseRate:
      result.generationAc > 0
        ? (result.selfUsed / result.generationAc) * 100
        : 0,
    batteryKwh: kwh(totalBatteryWh),
    fullCycles:
      totalBatteryWh > 0 ? result.batteryDischarge / kwh(totalBatteryWh) : 0,
    units: unitResults,
    ...(perHour ? { hourly: perHour } : {}),
    monthly: monthly.map((m) =>
      Object.fromEntries(Object.entries(m).map(([k, v]) => [k, kwh(v)])),
    ),
  }
}
