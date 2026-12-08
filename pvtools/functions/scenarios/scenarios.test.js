import { describe, expect, it } from 'vitest'

import regressionDb from '../regression.json'
import { generateDayTimeOrder } from '../energyFlow.js'
import {
  completeConsumption,
  measuredFromHomeAssistant,
} from './consumption.js'
import { evaluateStep, internalRate, paybackTime } from './economics.js'
import { evaluateProject } from './evaluate.js'
import {
  activeOptionIds,
  newExtension,
  newProject,
  newRoof,
  newSystem,
  resolveSetup,
} from './model.js'
import { simulateSetup } from './simulate.js'
import { buildReport } from './report.js'
import { buildHourlyCsv } from './hourlyExport.js'
import { analyzeConsumptionCsv } from '../consumptionImport.js'

const dayTimes = generateDayTimeOrder(2021)
// 1 kWp: bell curve over the day, more in summer
const south = Float64Array.from(dayTimes, (key) => {
  const hour = Number(key.slice(9))
  const month = Number(key.slice(4, 6))
  const season = 0.4 + 0.6 * Math.sin((Math.PI * (month - 0.5)) / 12)
  return Math.max(0, Math.sin((Math.PI * (hour - 5)) / 15)) * 800 * season
})
const generation = { '30|0': south, '30|-90': south.map((v) => v * 0.8) }
const consumption = dayTimes.map(() => 500)
const settings = newProject().settings

const project = () => {
  const p = newProject()
  const a = newSystem('existing', {
    name: 'A',
    roofs: [newRoof({ kwp: 6, aspect: 0 })],
    inverterKw: 5,
    batteryKwh: 5,
    batteryPowerKw: 2.5,
    feedInTariffCt: 12,
  })
  const b = newSystem('option', {
    name: 'B',
    roofs: [newRoof({ kwp: 4, aspect: -90 })],
    inverterKw: 4,
    feedInTariffCt: 8,
    cost: 6000,
  })
  const battery = newExtension(a.id, {
    name: 'Speicher +5',
    batteryKwh: 5,
    batteryPowerKw: 2.5,
    cost: 3000,
  })
  const moreModules = newExtension(b.id, {
    name: 'Garage',
    roofs: [newRoof({ kwp: 2, aspect: 0 })],
    inverterKw: 6,
    cost: 2000,
  })
  p.systems.push(a, b)
  p.extensions.push(battery, moreModules)
  return { p, a, b, battery, moreModules }
}

describe('model', () => {
  it('resolves systems with extensions', () => {
    const { p, a, b, battery, moreModules } = project()
    expect(resolveSetup(p, [])).toHaveLength(1)
    const setup = resolveSetup(p, [b.id, battery.id, moreModules.id])
    const sysA = setup.find((s) => s.id === a.id)
    const sysB = setup.find((s) => s.id === b.id)
    expect(sysA.batteryWh).toBe(10000)
    expect(sysA.batteryPowerW).toBe(5000)
    expect(sysB.inverterW).toBe(6000)
    expect(sysB.units.map((u) => u.tariff)).toEqual([0.08, 0.08])
  })

  it('needs the option system for its extension', () => {
    const { p, moreModules } = project()
    moreModules.active = true
    expect(activeOptionIds(p)).toEqual([])
  })
})

describe('simulateSetup', () => {
  const run = (setup, extra = {}) =>
    simulateSetup({
      setup,
      generation,
      consumption,
      dayTimes,
      settings: { ...settings, ...extra },
      regressionDb,
    })

  it('keeps the energy balance', () => {
    const { p, b } = project()
    const r = run(resolveSetup(p, [b.id]))
    expect(r.consumption).toBeCloseTo(r.selfUsed + r.gridImport, 3)
    expect(r.generationDc).toBeCloseTo(r.generationAc + r.clipped, 3)
    expect(r.units.reduce((s, u) => s + u.feedIn, 0)).toBeCloseTo(r.feedIn, 3)
    expect(r.generationAc).toBeGreaterThanOrEqual(
      r.selfUsed - r.selfUsedBattery + r.feedIn + r.curtailed,
    )
  })

  it('more PV and battery never increase the grid import', () => {
    const { p, b, battery } = project()
    const base = run(resolveSetup(p, []))
    const more = run(resolveSetup(p, [b.id, battery.id]))
    expect(more.gridImport).toBeLessThan(base.gridImport)
    expect(more.feedInRevenue).toBeGreaterThan(base.feedInRevenue)
  })

  it('applies the feed-in limit of a system', () => {
    const { p, a } = project()
    a.feedInLimitKw = 1
    a.batteryKwh = 0
    const r = run(resolveSetup(p, []))
    expect(r.curtailed).toBeGreaterThan(0)
    expect(r.feedIn).toBeLessThanOrEqual((dayTimes.length * 1000) / 1000)
  })
})

describe('battery mode and tariff change', () => {
  const run = (setup) =>
    simulateSetup({
      setup,
      generation,
      consumption,
      dayTimes,
      settings,
      regressionDb,
    })

  it('an own battery only stores the surplus of its system', () => {
    const { p, a, b } = project()
    a.batteryKwh = 0
    a.roofs[0].kwp = 8
    b.roofs[0].kwp = 0.5 // little own surplus
    b.batteryKwh = 10
    b.batteryPowerKw = 5
    const sharedResult = run(resolveSetup(p, [b.id]))
    b.batteryMode = 'own'
    const ownResult = run(resolveSetup(p, [b.id]))
    for (const r of [sharedResult, ownResult]) {
      expect(r.consumption).toBeCloseTo(r.selfUsed + r.gridImport, 3)
      expect(r.units.reduce((s, u) => s + u.feedIn, 0)).toBeCloseTo(r.feedIn, 3)
      expect(r.selfUsedBattery).toBeGreaterThan(0)
    }
    expect(ownResult.selfUsedBattery).toBeLessThan(sharedResult.selfUsedBattery)
  })

  it('a tariff change lowers the revenue from that year on', () => {
    const { p, b } = project()
    const base = run(resolveSetup(p, []))
    const next = run(resolveSetup(p, [b.id]))
    const s = {
      ...settings,
      startYear: 2030,
      degradationPercent: 0,
      priceIncreasePercent: 0,
    }
    const constant = evaluateStep({ base, next, cost: 6000, settings: s })
    b.tariffChangeYear = 2035
    b.tariffAfterCt = 0
    const nextChanged = run(resolveSetup(p, [b.id]))
    const changed = evaluateStep({
      base,
      next: nextChanged,
      cost: 6000,
      settings: s,
    })
    expect(changed.benefits[4]).toBeCloseTo(constant.benefits[4], 6)
    expect(changed.benefits[5]).toBeLessThan(constant.benefits[5])
  })
})

describe('economics', () => {
  it('payback and rate of return', () => {
    const benefits = new Array(20).fill(100)
    expect(paybackTime(1000, benefits)).toBeCloseTo(10)
    expect(internalRate(1000, benefits)).toBeCloseTo(7.75, 1)
    expect(paybackTime(5000, benefits)).toBe(Infinity)
    expect(internalRate(5000, benefits)).toBeLessThan(0)
    expect(internalRate(5000, [-1, -1])).toBeNull()
  })

  it('price increase raises the benefit of less grid import', () => {
    const base = {
      gridImport: 4000,
      feedInRevenue: 0,
      feedIn: 0,
      generationAc: 0,
    }
    const next = {
      gridImport: 3000,
      feedInRevenue: 50,
      feedIn: 600,
      generationAc: 1000,
    }
    const flat = evaluateStep({
      base,
      next,
      cost: 3000,
      settings: { ...settings, priceIncreasePercent: 0, degradationPercent: 0 },
    })
    expect(flat.firstYear).toBeCloseTo(1000 * 0.32 + 50)
    const rising = evaluateStep({ base, next, cost: 3000, settings })
    expect(rising.totalGain).toBeGreaterThan(flat.totalGain - 1e-6)
  })
})

describe('consumption', () => {
  it('keeps measured hours and estimates the rest', () => {
    const measured = new Map(
      dayTimes
        .filter((key) => Number(key.slice(4, 6)) <= 6)
        .map((key) => [key.slice(4), 400]),
    )
    const { values, report } = completeConsumption({
      dayTimes,
      measured,
      yearlyKwh: 9999,
    })
    expect(values[0]).toBe(400)
    expect(report.measuredHours).toBe(measured.size)
    expect(report.estimatedHours).toBe(dayTimes.length - measured.size)
    expect(report.months[0].estimatedHours).toBe(0)
    expect(report.months[11].estimatedHours).toBe(31 * 24)
    // level of the measured hours, not the yearly value
    expect(report.totalKwh).toBeGreaterThan(2500)
    expect(report.totalKwh).toBeLessThan(5000)
  })

  it('estimates everything from the yearly value without measurements', () => {
    const { report } = completeConsumption({ dayTimes, yearlyKwh: 4000 })
    expect(report.estimatedShare).toBeCloseTo(100)
    expect(report.totalKwh).toBeCloseTo(4000, 0)
  })

  it('adds Home Assistant sensors with their sign', () => {
    const start = Date.UTC(2024, 0, 1, 11) // 12:00 in Berlin
    const { measured, incomplete } = measuredFromHomeAssistant(
      [
        { id: 'import', sign: 1 },
        { id: 'export', sign: -1 },
        { id: 'pv', sign: 1 },
      ],
      {
        import: [
          { start, change: 0.2 },
          { start: start + 3600000, change: 0.3 },
        ],
        export: [{ start, change: 1 }],
        pv: [{ start, change: 1.5 }],
      },
    )
    expect(measured.get('0101:12')).toBeCloseTo(700)
    expect(measured.has('0101:13')).toBe(false)
    expect(incomplete).toBe(1)
  })
})

describe('evaluateProject', () => {
  it('ranks the next steps from the scenario', () => {
    const { p, b } = project()
    b.active = true
    const result = evaluateProject({
      project: p,
      generation,
      consumption,
      dayTimes,
      regressionDb,
    })
    expect(result.activeIds).toEqual([b.id])
    expect(result.scenario.cost).toBe(6000)
    expect(result.contributions).toHaveLength(1)
    expect(result.candidates.map((c) => c.name).sort()).toEqual([
      'A: Speicher +5',
      'B: Garage',
    ])
    expect(result.candidates.every((c) => Number.isFinite(c.totalGain))).toBe(
      true,
    )
  })
})

describe('buildReport', () => {
  it('contains all inputs and results without gaps', () => {
    const { p, b, moreModules } = project()
    b.active = true
    b.tariffChangeYear = 2040
    p.location = { lat: 54.3, lon: 10.1, name: 'Kiel' }
    const result = evaluateProject({
      project: p,
      generation,
      consumption,
      dayTimes,
      regressionDb,
    })
    const { report } = completeConsumption({ dayTimes, yearlyKwh: 4000 })
    const text = buildReport({ project: p, consumptionReport: report, result })
    for (const part of [
      '## Bestand',
      '## Optionen',
      '## Verbrauch',
      'Mögliche nächste Schritte',
      'Kiel',
      moreModules.name,
      'ab 2040',
    ])
      expect(text).toContain(part)
    expect(text).not.toMatch(/undefined|NaN/)
    expect(
      buildReport({ project: p, consumptionReport: report, result: null }),
    ).toContain('Noch nicht berechnet')
  })
})

describe('buildHourlyCsv', () => {
  it('exports every hour and can be imported again', () => {
    const { p } = project()
    const measured = new Map(
      dayTimes.slice(0, 240).map((k) => [k.slice(4), 300]),
    )
    const { values, estimated } = completeConsumption({
      dayTimes,
      measured,
      yearlyKwh: 4000,
    })
    const csv = buildHourlyCsv({
      project: p,
      dayTimes,
      consumption: values,
      estimated,
      generation,
    })
    const lines = csv.trim().split('\n')
    expect(lines).toHaveLength(dayTimes.length + 1)
    expect(lines[0]).toBe('Datetime;Power;Verbrauch_Quelle;"PV_DC_Wh A"')
    expect(lines[13]).toMatch(/^20210101:12;300,0;gemessen;\d+,\d$/)
    const analysis = analyzeConsumptionCsv(csv)
    expect(analysis.errors ?? []).toEqual([])
    expect(analysis.stats.records).toBe(dayTimes.length)
    expect(analysis.stats.totalKwh).toBeCloseTo(
      values.reduce((s, v) => s + v, 0) / 1000,
      0,
    )
  })
})

describe('simulated hourly values', () => {
  it('add up to the yearly totals and are exported', () => {
    const { p, b } = project()
    b.batteryKwh = 4
    b.batteryMode = 'own'
    const r = simulateSetup({
      setup: resolveSetup(p, [b.id]),
      generation,
      consumption,
      dayTimes,
      settings,
      regressionDb,
      hourly: true,
    })
    const sum = (key) => r.hourly[key].reduce((s, v) => s + v, 0) / 1000
    for (const key of [
      'generationAc',
      'clipped',
      'selfUsed',
      'selfUsedBattery',
      'gridImport',
      'feedIn',
      'curtailed',
      'losses',
    ])
      expect(sum(key)).toBeCloseTo(r[key], 3)
    expect(Math.max(...r.hourly.batterySoc)).toBeLessThanOrEqual(9000 + 1e-6)
    const { values, estimated } = completeConsumption({
      dayTimes,
      yearlyKwh: 4000,
    })
    const csv = buildHourlyCsv({
      project: p,
      dayTimes,
      consumption: values,
      estimated,
      generation,
      simulated: r.hourly,
    })
    const head = csv.split('\n')[0].split(';')
    expect(head).toContain('"Sim_Netzbezug_Wh"')
    expect(head).toHaveLength(4 + 9)
  })
})
