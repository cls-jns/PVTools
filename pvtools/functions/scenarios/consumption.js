import { getConsumptionProfile } from '../consumptionProfiles.js'

/**
 * Hourly consumption for the scenario planner.
 *
 * Measured values (Home Assistant or CSV) are used where they exist. Every
 * hour without a measured value is estimated with the H0 profile (calibrated)
 * scaled to the level of the measured hours. The report says exactly what
 * was measured and what was estimated.
 *
 * measured: Map 'MMDD:HH' → Wh (month, day, hour in German local time)
 */

const PROFILE = 'h0Calibrated'
// below one week of measured values the level comes from the yearly value
const MIN_MEASURED_HOURS = 24 * 7

const pad = (value) => String(value).padStart(2, '0')

const berlin = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Berlin',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  hourCycle: 'h23',
})

/** epoch ms → 'YYYYMMDD:HH' in German local time */
export const berlinKey = (ms) => {
  const parts = Object.fromEntries(
    berlin.formatToParts(new Date(ms)).map((p) => [p.type, p.value]),
  )
  return `${parts.year}${parts.month}${parts.day}:${pad(Number(parts.hour) % 24)}`
}

/**
 * Home Assistant statistics → measured consumption.
 * sensors: [{ id, sign: 1 | -1 }], e.g. grid import +1, grid export -1,
 * PV generation +1, battery discharge +1, battery charge -1.
 * data: id → [{ start (ms or ISO), change (kWh) }]
 * An hour counts as measured only if every sensor has a value for it.
 */
export const measuredFromHomeAssistant = (sensors, data) => {
  const perHour = new Map()
  sensors.forEach((sensor, index) => {
    for (const row of data[sensor.id] || []) {
      if (row.change === null || row.change === undefined) continue
      const start =
        typeof row.start === 'number' ? row.start : Date.parse(row.start)
      if (!Number.isFinite(start)) continue
      const key = berlinKey(start)
      const entry = perHour.get(key) || { sum: 0, seen: new Set() }
      entry.sum += sensor.sign * Number(row.change) * 1000
      entry.seen.add(index)
      perHour.set(key, entry)
    }
  })
  const measured = new Map()
  let incomplete = 0
  let negative = 0
  let first = null
  let last = null
  for (const key of [...perHour.keys()].sort()) {
    const entry = perHour.get(key)
    if (entry.seen.size < sensors.length) {
      incomplete++
      continue
    }
    if (entry.sum < 0) {
      negative++
      continue
    }
    measured.set(key.slice(4), entry.sum) // newer years overwrite older ones
    first ??= key
    last = key
  }
  return { measured, incomplete, negative, first, last }
}

/** CSV analysis (consumptionImport.js) → measured consumption */
export const measuredFromCsv = (analysis) => {
  const measured = new Map()
  let first = null
  let last = null
  for (const [key, value] of analysis.values) {
    if (value === null || value === undefined || !Number.isFinite(value))
      continue
    measured.set(key.slice(4), value)
    first ??= key
    last = key
  }
  return { measured, incomplete: 0, negative: 0, first, last }
}

/**
 * Consumption per hour of the weather year with a report.
 * @param {Object} params
 * @param {Array}  params.dayTimes   'YYYYMMDD:HH' of the weather year
 * @param {Map}    [params.measured] 'MMDD:HH' → Wh
 * @param {number} params.yearlyKwh  used when there are (almost) no measured values
 */
export const completeConsumption = ({ dayTimes, measured, yearlyKwh }) => {
  const year = Number(dayTimes[0].slice(0, 4))
  const profile = getConsumptionProfile(PROFILE).build({
    year,
    consumptionYear: 1000000, // 1 MWh, scaled below
  })
  const shape = dayTimes.map((key) => profile[key]?.P ?? 0)
  const shapeSum = shape.reduce((s, v) => s + v, 0)

  const isMeasured = dayTimes.map((key) => measured?.has(key.slice(4)) ?? false)
  const measuredHours = isMeasured.filter(Boolean).length
  let measuredSum = 0
  let shapeAtMeasured = 0
  dayTimes.forEach((key, h) => {
    if (!isMeasured[h]) return
    measuredSum += measured.get(key.slice(4))
    shapeAtMeasured += shape[h]
  })

  const enough = measuredHours >= MIN_MEASURED_HOURS && shapeAtMeasured > 0
  const scale = enough
    ? measuredSum / shapeAtMeasured
    : ((Number(yearlyKwh) || 0) * 1000) / shapeSum
  const values = dayTimes.map((key, h) =>
    isMeasured[h] && enough ? measured.get(key.slice(4)) : shape[h] * scale,
  )
  const estimated = isMeasured.map((m) => !(m && enough))

  const months = Array.from({ length: 12 }, (_, i) => ({
    month: i + 1,
    measuredKwh: 0,
    estimatedKwh: 0,
    hours: 0,
    estimatedHours: 0,
  }))
  dayTimes.forEach((key, h) => {
    const m = months[Number(key.slice(4, 6)) - 1]
    m.hours++
    if (estimated[h]) {
      m.estimatedHours++
      m.estimatedKwh += values[h] / 1000
    } else m.measuredKwh += values[h] / 1000
  })
  const totalKwh = values.reduce((s, v) => s + v, 0) / 1000
  const estimatedKwh = months.reduce((s, m) => s + m.estimatedKwh, 0)
  const estimatedHours = estimated.filter(Boolean).length

  return {
    values,
    estimated,
    report: {
      hours: dayTimes.length,
      measuredHours: dayTimes.length - estimatedHours,
      estimatedHours,
      totalKwh,
      estimatedKwh,
      estimatedShare: totalKwh > 0 ? (estimatedKwh / totalKwh) * 100 : 100,
      method: enough
        ? measuredHours === dayTimes.length
          ? 'Alle Stunden gemessen.'
          : `Fehlende Stunden nach Lastprofil H0 (kalibriert) geschätzt, auf das Niveau der ${measuredHours.toLocaleString('de-DE')} gemessenen Stunden skaliert (Faktor ${(scale * 1000).toLocaleString('de-DE', { maximumFractionDigits: 0 })} kWh/Jahr-Äquivalent).`
        : `Vollständig geschätzt: Lastprofil H0 (kalibriert) mit ${Number(yearlyKwh || 0).toLocaleString('de-DE')} kWh pro Jahr${measuredHours ? ` (nur ${measuredHours} gemessene Stunden, zu wenig für eine Hochrechnung)` : ''}.`,
      months,
    },
  }
}
