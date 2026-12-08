import { activeOptionIds, orientationKey, resolveSetup } from './model.js'

/**
 * Hourly values as CSV (semicolon, decimal comma, for German spreadsheets).
 * The first two columns "Datetime" and "Power" have the format of the CSV
 * import, so the file can be imported again as consumption.
 *
 * Columns: Datetime, Power (consumption Wh), Verbrauch_Quelle (gemessen /
 * geschätzt), then the PV generation (DC, before the inverter) in Wh of every
 * system in the current scenario.
 */
const decimal = (value) =>
  (Math.round(value * 10) / 10).toFixed(1).replace('.', ',')

const csvName = (name) => `"${String(name).replace(/"/g, "'")}"`

export const buildHourlyCsv = ({
  project,
  dayTimes,
  consumption,
  estimated,
  generation,
}) => {
  const setup = generation
    ? resolveSetup(project, activeOptionIds(project))
    : []
  const systemColumns = setup.map((system) => {
    const values = new Float64Array(dayTimes.length)
    for (const unit of system.units)
      for (const roof of unit.roofs) {
        const base = generation[orientationKey(roof)]
        const kwp = Number(roof.kwp) || 0
        if (!base || !kwp) continue
        for (let h = 0; h < values.length; h++) values[h] += base[h] * kwp
      }
    return { name: `PV_DC_Wh ${system.name}`, values }
  })
  const header = [
    'Datetime',
    'Power',
    'Verbrauch_Quelle',
    ...systemColumns.map((c) => csvName(c.name)),
  ].join(';')
  const rows = dayTimes.map((key, h) =>
    [
      key,
      decimal(consumption[h]),
      estimated[h] ? 'geschätzt' : 'gemessen',
      ...systemColumns.map((c) => decimal(c.values[h])),
    ].join(';'),
  )
  return [header, ...rows].join('\n') + '\n'
}
