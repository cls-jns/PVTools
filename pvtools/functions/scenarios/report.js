import { tariffIn } from './model.js'

/**
 * All inputs, the consumption data basis and the results as Markdown, to be
 * copied into a chat (e.g. to discuss or check the results with an AI).
 * Hourly values are left out (8760 rows), monthly sums are included.
 */

const MONTHS = [
  'Jan',
  'Feb',
  'Mär',
  'Apr',
  'Mai',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Okt',
  'Nov',
  'Dez',
]

const n = (value, digits = 0) =>
  Number.isFinite(Number(value)) && value !== null && value !== ''
    ? Number(value).toLocaleString('de-DE', {
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
      })
    : '–'
const kwh = (v) => `${n(v)} kWh`
const eur = (v) => `${n(v)} €`
const pct = (v, d = 1) => `${n(v, d)} %`
const yrs = (v) =>
  Number.isFinite(v) ? `${n(v, 1)} Jahre` : 'nicht im Zeitraum'
const irr = (v) => (v === null || v === undefined ? '–' : pct(v))

const table = (head, rows) =>
  [
    `| ${head.join(' | ')} |`,
    `| ${head.map(() => '---').join(' | ')} |`,
    ...rows.map((row) => `| ${row.join(' | ')} |`),
  ].join('\n')

const roofText = (roof) =>
  `${roof.name ? roof.name + ': ' : ''}${n(roof.kwp, 2)} kWp, Azimut ${n(roof.aspect)}° (0 = Süd, -90 = Ost, 90 = West), Neigung ${n(roof.angle)}°`

const systemBlock = (system) => {
  const lines = [
    `### ${system.name} (${system.kind === 'existing' ? 'Bestand' : `Option, ${system.active ? 'aktiv' : 'inaktiv'}`})`,
    ...system.roofs.map((roof) => `- Modulfeld ${roofText(roof)}`),
    `- Wechselrichter: ${system.inverterKw > 0 ? n(system.inverterKw, 1) + ' kW AC' : 'ohne Grenze'}`,
    `- Max. Einspeisung: ${system.feedInLimitKw > 0 ? n(system.feedInLimitKw, 1) + ' kW' : 'ohne Grenze'}`,
    `- Speicher: ${system.batteryKwh > 0 ? `${n(system.batteryKwh, 1)} kWh, Leistung ${system.batteryPowerKw > 0 ? n(system.batteryPowerKw, 1) + ' kW' : 'ohne Grenze'}, ${system.batteryMode === 'own' ? 'eigener Speicher (lädt nur Überschuss dieser Anlage)' : 'zusammengeschlossen (lädt Überschuss aller Anlagen)'}` : 'keiner'}`,
    `- Einspeisevergütung: ${n(system.feedInTariffCt, 2)} ct/kWh${system.tariffChangeYear ? `, ab ${system.tariffChangeYear}: ${n(system.tariffAfterCt, 2)} ct/kWh` : ''}`,
  ]
  if (system.kind === 'option')
    lines.push(
      `- Kosten: ${eur(system.cost)} einmalig, ${eur(system.yearlyCost)} pro Jahr`,
    )
  return lines.join('\n')
}

const extensionBlock = (ext, systems) => {
  const target = systems.find((s) => s.id === ext.systemId)
  return [
    `### ${ext.name} (Erweiterung von „${target?.name ?? '?'}“, ${ext.active ? 'aktiv' : 'inaktiv'})`,
    ...ext.roofs.map((roof) => `- Zusätzliches Modulfeld ${roofText(roof)}`),
    ext.batteryKwh > 0
      ? `- Zusätzlicher Speicher: ${n(ext.batteryKwh, 1)} kWh, Leistung +${n(ext.batteryPowerKw, 1)} kW`
      : null,
    ext.inverterKw > 0
      ? `- Wechselrichter danach: ${n(ext.inverterKw, 1)} kW`
      : null,
    `- Vergütung neue Module: ${ext.feedInTariffCt === null || ext.feedInTariffCt === undefined ? 'wie Anlage' : n(ext.feedInTariffCt, 2) + ' ct/kWh'}`,
    `- Kosten: ${eur(ext.cost)} einmalig, ${eur(ext.yearlyCost)} pro Jahr`,
  ]
    .filter(Boolean)
    .join('\n')
}

const resultRows = (base, current) => {
  return [
    ['PV-Erzeugung DC (vor WR)', base.generationDc, current?.generationDc, kwh],
    ['PV-Erzeugung AC', base.generationAc, current?.generationAc, kwh],
    ['Abgeregelt am Wechselrichter', base.clipped, current?.clipped, kwh],
    [
      'Abgeregelt durch Einspeisegrenze',
      base.curtailed,
      current?.curtailed,
      kwh,
    ],
    ['Verbrauch', base.consumption, current?.consumption, kwh],
    ['Eigenverbrauch', base.selfUsed, current?.selfUsed, kwh],
    ['davon aus Speicher', base.selfUsedBattery, current?.selfUsedBattery, kwh],
    ['Netzbezug', base.gridImport, current?.gridImport, kwh],
    ['Einspeisung', base.feedIn, current?.feedIn, kwh],
    ['Verluste (WR, Speicher)', base.losses, current?.losses, kwh],
    ['Autarkie', base.selfSufficiency, current?.selfSufficiency, (v) => pct(v)],
    [
      'Eigenverbrauchsquote',
      base.selfUseRate,
      current?.selfUseRate,
      (v) => pct(v),
    ],
    [
      'Speicher gesamt',
      base.batteryKwh,
      current?.batteryKwh,
      (v) => `${n(v, 1)} kWh`,
    ],
    [
      'Vollzyklen Speicher',
      base.fullCycles,
      current?.fullCycles,
      (v) => n(v, 0),
    ],
    [
      'Einspeisevergütung 1. Jahr',
      base.feedInRevenue,
      current?.feedInRevenue,
      eur,
    ],
  ].map(([label, a, b, format]) =>
    current ? [label, format(a), format(b), format(b - a)] : [label, format(a)],
  )
}

const stepRow = (step) => [
  step.name,
  eur(step.cost),
  eur(step.firstYear),
  kwh(step.lessGridImport),
  kwh(step.moreGeneration),
  yrs(step.payback),
  irr(step.irr),
  eur(step.totalGain),
]
const STEP_HEAD = [
  'Option',
  'Kosten',
  'Mehrertrag 1. Jahr',
  'weniger Netzbezug',
  'mehr Erzeugung AC',
  'Amortisation',
  'Rendite',
  'Gewinn im Zeitraum',
]

export const buildReport = ({ project, consumptionReport, result }) => {
  const s = project.settings
  const c = project.consumption
  const measured =
    c.source !== 'yearly' && c.measured?.source === c.source ? c.measured : null
  const parts = []

  parts.push(
    '# PVTools Szenarien – Daten',
    `Erstellt: ${new Date().toLocaleString('de-DE')}. Alle Energiewerte pro Jahr. Erzeugung: PVGIS-Stundenwerte, Verbrauch: siehe Datenbasis.`,
  )

  parts.push(
    '## Standort und Annahmen',
    [
      `- Standort: ${project.location.name || '–'} (Breite ${n(project.location.lat, 4)}, Länge ${n(project.location.lon, 4)})`,
      `- Wetterjahr (PVGIS): ${project.weatherYear}, Systemverluste ${pct(s.systemLossPercent)}`,
      `- Strompreis: ${n(s.gridPriceCt, 2)} ct/kWh, Steigerung ${pct(s.priceIncreasePercent)} pro Jahr`,
      `- Betrachtung: ${s.years} Jahre ab ${s.startYear}, Modul-Alterung ${pct(s.degradationPercent)} pro Jahr`,
      `- Speicher: Wirkungsgrad je Laden/Entladen ${pct(s.batteryEfficiencyPercent)}, min. Ladestand ${pct(s.batterySocMinPercent, 0)}`,
      `- Einspeisegrenze Netzanschluss: ${s.gridFeedInLimitKw > 0 ? n(s.gridFeedInLimitKw, 1) + ' kW' : 'keine'}`,
    ].join('\n'),
  )

  // consumption
  const r = consumptionReport
  const consumptionLines = [
    `- Quelle: ${{ yearly: 'Jahreswert mit Lastprofil', csv: 'CSV-Datei', ha: 'Home Assistant' }[c.source]}`,
    `- Jahresverbrauch (für Schätzung): ${kwh(c.yearlyKwh)}`,
  ]
  if (measured) {
    consumptionLines.push(
      `- Messzeitraum: ${measured.first ?? '–'} bis ${measured.last ?? '–'}${measured.fileName ? `, Datei ${measured.fileName}` : ''}`,
    )
    if (measured.sensors)
      consumptionLines.push(
        `- Formel aus Sensoren: ${measured.sensors.join(' ')}`,
      )
    if (measured.incomplete)
      consumptionLines.push(
        `- Stunden ohne Werte aller Sensoren: ${n(measured.incomplete)} (geschätzt)`,
      )
    if (measured.negative)
      consumptionLines.push(
        `- Stunden mit negativem Verbrauch: ${n(measured.negative)} (geschätzt)`,
      )
  }
  if (c.source === 'ha' && c.ha.sensors.length)
    consumptionLines.push(
      `- Gewählte Sensoren: ${c.ha.sensors.map((x) => `${x.sign > 0 ? '+' : '−'} ${x.id || '(leer)'} [${x.role}]`).join(', ')}, Zeitraum ${c.ha.days} Tage`,
    )
  consumptionLines.push(
    `- Ergebnis: ${kwh(r.totalKwh)} pro Jahr, ${pct(Math.max(0, 100 - r.estimatedShare), 0)} gemessen (${n(r.measuredHours)} h), ${pct(r.estimatedShare, 0)} geschätzt (${n(r.estimatedHours)} h)`,
    `- Methode: ${r.method}`,
  )
  parts.push(
    '## Verbrauch (Datenbasis)',
    consumptionLines.join('\n'),
    table(
      ['Monat', 'gemessen', 'geschätzt', 'geschätzte Stunden'],
      r.months.map((m) => [
        MONTHS[m.month - 1],
        kwh(m.measuredKwh),
        kwh(m.estimatedKwh),
        `${n(m.estimatedHours)} von ${n(m.hours)}`,
      ]),
    ),
  )

  // systems
  const existing = project.systems.filter((x) => x.kind === 'existing')
  const options = project.systems.filter((x) => x.kind === 'option')
  parts.push(
    '## Bestand',
    existing.length ? existing.map(systemBlock).join('\n\n') : 'keine',
  )
  parts.push(
    '## Optionen',
    [
      ...options.map(systemBlock),
      ...project.extensions.map((e) => extensionBlock(e, project.systems)),
    ].join('\n\n') || 'keine',
  )

  // results
  if (!result) {
    parts.push('## Ergebnisse', 'Noch nicht berechnet.')
    return parts.join('\n\n') + '\n'
  }
  const { base, current, scenario } = result
  parts.push(
    `## Ergebnisse ${scenario ? 'Bestand gegenüber Szenario' : 'Bestand'} (1. Jahr)`,
    scenario
      ? table(
          ['', 'Bestand', 'Szenario', 'Differenz'],
          resultRows(base, current),
        )
      : table(['', 'Bestand'], resultRows(base, null)),
  )
  if (scenario)
    parts.push(
      `Szenario gegenüber Bestand: Investition ${eur(scenario.cost)}, laufende Kosten ${eur(scenario.yearlyCost)}/Jahr, Mehrertrag 1. Jahr ${eur(scenario.firstYear)}, Amortisation ${yrs(scenario.payback)}, Rendite ${irr(scenario.irr)}, Gewinn über ${scenario.years} Jahre ${eur(scenario.totalGain)}.`,
    )

  parts.push(
    '### Einspeisung je Anlage (' + (scenario ? 'Szenario' : 'Bestand') + ')',
    table(
      [
        'Anlage / Modulfeld',
        'Erzeugung AC',
        'Einspeisung',
        'Vergütung',
        'Erlös 1. Jahr',
      ],
      current.units.map((u) => [
        u.name,
        kwh(u.generation),
        kwh(u.feedIn),
        `${n(u.tariff * 100, 2)} ct${u.changeYear ? `, ab ${u.changeYear}: ${n(tariffIn(u, u.changeYear) * 100, 2)} ct` : ''}`,
        eur(u.revenue),
      ]),
    ),
  )
  parts.push(
    '### Monatswerte (' + (scenario ? 'Szenario' : 'Bestand') + ')',
    table(
      [
        'Monat',
        'Erzeugung AC',
        'Verbrauch',
        'Eigenverbrauch',
        'Netzbezug',
        'Einspeisung',
      ],
      current.monthly.map((m, i) => [
        MONTHS[i],
        kwh(m.generation),
        kwh(m.consumption),
        kwh(m.selfUsed),
        kwh(m.gridImport),
        kwh(m.feedIn),
      ]),
    ),
  )
  if (result.contributions.length)
    parts.push(
      '### Beitrag jeder aktiven Option (Szenario mit gegenüber ohne)',
      table(STEP_HEAD, result.contributions.map(stepRow)),
    )
  parts.push(
    `### Mögliche nächste Schritte (zusätzlich zum ${scenario ? 'Szenario' : 'Bestand'})`,
    result.candidates.length
      ? table(
          STEP_HEAD,
          [...result.candidates]
            .sort((a, b) => b.totalGain - a.totalGain)
            .map(stepRow),
        )
      : 'keine weiteren Optionen',
  )
  parts.push(
    '## Rechenmodell (vereinfacht)',
    [
      '- Stundenwerte über ein Jahr; innerhalb der Stunde Lastverteilung (Lastspitzen) nach PVTools-Modell „Lastverteilung“.',
      '- Jede Anlage wird durch ihren Wechselrichter begrenzt; alle Anlagen decken gemeinsam den Hausverbrauch.',
      '- Zusammengeschlossene Speicher = ein gemeinsamer Speicher; eigener Speicher lädt nur Überschuss seiner Anlage.',
      '- Einspeisung wird nach Anteil an der PV-Leistung der Stunde auf die Anlagen verteilt.',
      '- Wirtschaftlichkeit: Mehrertrag = weniger Netzbezug × Strompreis (mit Steigerung) + Mehr-Einspeiseerlös, mit Modul-Alterung, minus laufende Kosten. Rendite = interner Zinsfuß.',
    ].join('\n'),
  )
  return parts.join('\n\n') + '\n'
}
