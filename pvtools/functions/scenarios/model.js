/**
 * Data model of the scenario planner (page /szenarien).
 *
 * A project holds the systems in operation ("Bestand") and the options that
 * can be switched on and off to try out a scenario:
 *
 *   systems     PV systems. kind 'existing' = in operation, always included;
 *               kind 'option' = a possible new system, included when active.
 *   extensions  additions to a system (existing or option): more roofs, more
 *               battery capacity, a new inverter power. Included when active
 *               (and when its system is included).
 *
 * Units as entered by the user: kWp, kW, kWh, ct/kWh, €.
 * The simulation (simulate.js) converts to W / Wh.
 */

let counter = 0
export const newId = (prefix) =>
  `${prefix}-${Date.now().toString(36)}-${(counter++).toString(36)}`

export const newRoof = (values = {}) => ({
  id: newId('roof'),
  name: '',
  kwp: 5,
  aspect: 0, // PVGIS azimuth: 0 = south, -90 = east, 90 = west
  angle: 30,
  ...values,
})

export const newSystem = (kind = 'existing', values = {}) => ({
  id: newId('sys'),
  kind,
  active: kind === 'option' ? false : true,
  name: kind === 'option' ? 'Neue Anlage' : 'Anlage',
  roofs: [newRoof()],
  inverterKw: 5, // AC power of the inverter, 0 = no limit
  feedInLimitKw: 0, // feed-in limit of this system, 0 = no limit
  batteryKwh: 0,
  batteryPowerKw: 0, // charge and discharge power, 0 = no limit
  // 'shared': battery controls on the grid meter and stores the surplus of
  // all systems; 'own': it only stores the surplus of this system
  batteryMode: 'shared',
  feedInTariffCt: 7.86,
  // the tariff changes in this year (e.g. end of the EEG), null = never
  tariffChangeYear: null,
  tariffAfterCt: 0,
  cost: 0, // investment, only for options
  yearlyCost: 0, // e.g. insurance, maintenance, only for options
  ...values,
})

export const newExtension = (systemId, values = {}) => ({
  id: newId('ext'),
  systemId,
  active: false,
  name: 'Erweiterung',
  roofs: [],
  batteryKwh: 0, // additional capacity
  batteryPowerKw: 0, // additional charge and discharge power
  inverterKw: 0, // inverter power after the extension, 0 = unchanged
  feedInTariffCt: null, // tariff for the new modules, null = like the system
  cost: 0,
  yearlyCost: 0,
  ...values,
})

export const DEFAULT_SETTINGS = {
  startYear: new Date().getFullYear(), // first year of the economics
  gridPriceCt: 32, // electricity price
  priceIncreasePercent: 2, // per year
  years: 20, // period under review
  degradationPercent: 0.5, // module degradation per year
  batteryEfficiencyPercent: 95, // charging and discharging, each
  batterySocMinPercent: 10,
  gridFeedInLimitKw: 0, // at the grid connection, 0 = no limit
  systemLossPercent: 14, // PVGIS system loss
}

export const DEFAULT_CONSUMPTION = {
  source: 'yearly', // 'yearly' | 'csv' | 'ha'
  yearlyKwh: 5000,
  // Home Assistant statistics and how they add up to the consumption
  ha: { sensors: [], days: 365 },
}

export const newProject = () => ({
  version: 1,
  location: { lat: null, lon: null, name: '' },
  weatherYear: 2020,
  settings: { ...DEFAULT_SETTINGS },
  consumption: structuredClone(DEFAULT_CONSUMPTION),
  systems: [],
  extensions: [],
})

/** fills missing fields of a stored project with the defaults */
export const normalizeProject = (stored) => {
  const base = newProject()
  if (!stored || typeof stored !== 'object') return base
  return {
    ...base,
    ...stored,
    location: { ...base.location, ...stored.location },
    settings: { ...base.settings, ...stored.settings },
    consumption: {
      ...base.consumption,
      ...stored.consumption,
      ha: { ...base.consumption.ha, ...stored.consumption?.ha },
    },
    systems: (stored.systems || []).map((s) => newSystem(s.kind, s)),
    extensions: (stored.extensions || []).map((e) =>
      newExtension(e.systemId, e),
    ),
  }
}

/** a system is part of the setup if it exists or is an active option */
const systemIncluded = (system, activeIds) =>
  system.kind === 'existing' || activeIds.has(system.id)

/**
 * The effective systems for a set of active option ids (systems and
 * extensions). Returns plain systems with W / Wh values and generation
 * units: every unit has roofs and its own feed-in tariff (€/kWh).
 */
export const resolveSetup = (project, activeIds) => {
  const active = activeIds instanceof Set ? activeIds : new Set(activeIds)
  return project.systems
    .filter((system) => systemIncluded(system, active))
    .map((system) => {
      const extensions = project.extensions.filter(
        (ext) => ext.systemId === system.id && active.has(ext.id),
      )
      const changeYear = Number(system.tariffChangeYear) || null
      const systemTariff = {
        tariff: (Number(system.feedInTariffCt) || 0) / 100,
        tariffAfter: changeYear
          ? (Number(system.tariffAfterCt) || 0) / 100
          : null,
        changeYear,
      }
      const units = [
        {
          id: system.id,
          name: system.name,
          roofs: system.roofs,
          ...systemTariff,
        },
        ...extensions
          .filter((ext) => ext.roofs.length)
          .map((ext) => ({
            id: ext.id,
            name: `${system.name}: ${ext.name}`,
            roofs: ext.roofs,
            // new modules with their own tariff, otherwise like the system
            ...(ext.feedInTariffCt === null || ext.feedInTariffCt === undefined
              ? systemTariff
              : {
                  tariff: (Number(ext.feedInTariffCt) || 0) / 100,
                  tariffAfter: null,
                  changeYear: null,
                }),
          })),
      ].filter((unit) => unit.roofs.length)
      const inverterKw = extensions.reduce(
        (kw, ext) => (Number(ext.inverterKw) > 0 ? Number(ext.inverterKw) : kw),
        Number(system.inverterKw) || 0,
      )
      const sum = (key) =>
        extensions.reduce(
          (total, ext) => total + (Number(ext[key]) || 0),
          Number(system[key]) || 0,
        )
      // a battery without power limit stays unlimited
      const batteryPowerKw =
        Number(system.batteryKwh) > 0 && !(Number(system.batteryPowerKw) > 0)
          ? 0
          : sum('batteryPowerKw')
      return {
        id: system.id,
        name: system.name,
        units,
        inverterW: inverterKw * 1000,
        feedInLimitW: (Number(system.feedInLimitKw) || 0) * 1000,
        batteryWh: sum('batteryKwh') * 1000,
        batteryPowerW: batteryPowerKw * 1000,
        batteryMode: system.batteryMode === 'own' ? 'own' : 'shared',
      }
    })
}

/** feed-in tariff of a generation unit in € per kWh in a calendar year */
export const tariffIn = (unit, year) =>
  unit.changeYear && Number(year) >= unit.changeYear
    ? unit.tariffAfter
    : unit.tariff

/**
 * All options that can be switched on, with what they need: an extension of
 * an option system needs that system.
 */
export const listOptions = (project) => [
  ...project.systems
    .filter((system) => system.kind === 'option')
    .map((system) => ({
      id: system.id,
      type: 'system',
      name: system.name,
      cost: Number(system.cost) || 0,
      yearlyCost: Number(system.yearlyCost) || 0,
      requires: [],
    })),
  ...project.extensions
    .filter((ext) => project.systems.some((s) => s.id === ext.systemId))
    .map((ext) => {
      const system = project.systems.find((s) => s.id === ext.systemId)
      return {
        id: ext.id,
        type: 'extension',
        name: `${system.name}: ${ext.name}`,
        cost: Number(ext.cost) || 0,
        yearlyCost: Number(ext.yearlyCost) || 0,
        requires: system.kind === 'option' ? [system.id] : [],
      }
    }),
]

/** ids of the active options whose requirements are met */
export const activeOptionIds = (project) => {
  const options = listOptions(project)
  const on = new Set(
    [...project.systems, ...project.extensions]
      .filter((item) => item.active)
      .map((item) => item.id),
  )
  return options
    .filter((o) => on.has(o.id) && o.requires.every((id) => on.has(id)))
    .map((o) => o.id)
}

/** distinct roof orientations, each is fetched once from PVGIS (1 kWp) */
export const orientationKey = (roof) =>
  `${Number(roof.angle) || 0}|${Number(roof.aspect) || 0}`

export const allOrientations = (project) => {
  const roofs = [
    ...project.systems.flatMap((s) => s.roofs),
    ...project.extensions.flatMap((e) => e.roofs),
  ]
  return [...new Set(roofs.map(orientationKey))].map((key) => {
    const [angle, aspect] = key.split('|').map(Number)
    return { key, angle, aspect }
  })
}
