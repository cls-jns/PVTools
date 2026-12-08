<template>
  <main class="mx-auto max-w-7xl px-4 py-6 pb-24 sm:px-6">
    <div class="mb-6 flex flex-wrap items-end gap-3">
      <div class="flex-1">
        <h1 class="font-display text-2xl font-bold tracking-tight">
          Szenarien <BetaBadge />
        </h1>
        <p class="text-sm text-muted">
          Bestand erfassen, mögliche Anlagen und Erweiterungen anlegen, ein- und
          ausschalten und sehen, welcher nächste Schritt sich am meisten lohnt.
        </p>
      </div>
      <div class="flex flex-wrap items-center gap-2 text-xs">
        <span class="text-muted">
          <Save class="inline h-3.5 w-3.5" />
          {{
            storage === 'server'
              ? 'gespeichert in Home Assistant'
              : 'gespeichert in diesem Browser'
          }}
        </span>
        <button
          type="button"
          class="btn-ghost px-2.5 py-1.5 text-xs"
          @click="copyForChat"
        >
          <component
            :is="chatCopied ? Check : MessageSquare"
            class="h-3.5 w-3.5"
          />
          {{ chatCopied ? 'Kopiert' : 'Für Chat kopieren' }}
        </button>
        <button
          type="button"
          class="btn-ghost px-2.5 py-1.5 text-xs"
          @click="exportProject"
        >
          <Download class="h-3.5 w-3.5" /> Export
        </button>
        <label class="btn-ghost cursor-pointer px-2.5 py-1.5 text-xs">
          <Upload class="h-3.5 w-3.5" /> Import
          <input
            type="file"
            accept=".json,application/json"
            class="hidden"
            @change="onImport"
          />
        </label>
      </div>
    </div>

    <div class="grid gap-6 lg:grid-cols-12">
      <div class="space-y-4 lg:col-span-5">
        <!-- location -->
        <StepCard
          step="01"
          title="Standort & Wetterjahr"
          subtitle="Für die Erzeugung (PVGIS)"
        >
          <form class="mb-3 flex gap-2" @submit.prevent="search">
            <input
              v-model="query"
              class="input font-sans"
              type="text"
              placeholder="Adresse oder PLZ, z. B. 24103 Kiel"
            />
            <button type="submit" class="btn-ghost" :disabled="!query">
              <Search class="h-4 w-4" />
            </button>
          </form>
          <p v-if="locationMessage" class="mb-2 text-xs text-grid">
            {{ locationMessage }}
          </p>
          <p v-if="project.location.name" class="mb-2 text-xs text-muted">
            <MapPin class="inline h-3.5 w-3.5" /> {{ project.location.name }}
          </p>
          <div class="grid grid-cols-3 gap-2">
            <NumberField
              v-model="project.location.lat"
              label="Breite"
              unit="°"
              step="0.0001"
            />
            <NumberField
              v-model="project.location.lon"
              label="Länge"
              unit="°"
              step="0.0001"
            />
            <label class="block">
              <span
                class="mb-1 flex items-center gap-1 text-xs font-medium text-muted"
                >Wetterjahr</span
              >
              <select v-model.number="project.weatherYear" class="input">
                <option v-for="y in weatherYears" :key="y" :value="y">
                  {{ y }}
                </option>
              </select>
            </label>
          </div>
        </StepCard>

        <ConsumptionCard />

        <!-- settings -->
        <StepCard step="03" title="Preise & Annahmen">
          <div class="grid grid-cols-2 gap-3">
            <NumberField
              v-model="project.settings.gridPriceCt"
              label="Strompreis"
              unit="ct/kWh"
              :min="0"
              step="0.01"
            />
            <NumberField
              v-model="project.settings.priceIncreasePercent"
              label="Preissteigerung"
              unit="%/Jahr"
              step="0.1"
            />
            <NumberField
              v-model="project.settings.years"
              label="Betrachtungszeitraum"
              unit="Jahre"
              :min="1"
              :max="40"
              :step="1"
            />
            <NumberField
              v-model="project.settings.degradationPercent"
              label="Modul-Alterung"
              unit="%/Jahr"
              :min="0"
              step="0.1"
            />
            <NumberField
              v-model="project.settings.startYear"
              label="Startjahr"
              :min="2000"
              :max="2100"
              :step="1"
              hint="Erstes Jahr der Rechnung, wichtig für Vergütungen, die sich ab einem bestimmten Jahr ändern."
            />
          </div>
          <details class="mt-3">
            <summary class="cursor-pointer text-xs text-brand">
              Technik-Annahmen
            </summary>
            <div class="mt-3 grid grid-cols-2 gap-3">
              <NumberField
                v-model="project.settings.batteryEfficiencyPercent"
                label="Speicher-Wirkungsgrad"
                unit="%"
                :min="50"
                :max="100"
                step="0.5"
                hint="Je Laden und Entladen"
              />
              <NumberField
                v-model="project.settings.batterySocMinPercent"
                label="Speicher min. Ladestand"
                unit="%"
                :min="0"
                :max="90"
                :step="1"
              />
              <NumberField
                v-model="project.settings.gridFeedInLimitKw"
                label="Einspeisegrenze Netzanschluss"
                unit="kW"
                :min="0"
                step="0.1"
                hint="Gemeinsame Grenze aller Anlagen. 0 = keine."
              />
              <NumberField
                v-model="project.settings.systemLossPercent"
                label="Systemverluste (PVGIS)"
                unit="%"
                :min="0"
                :max="50"
                step="0.5"
                hint="Kabel, Verschmutzung, Modultoleranz. PVGIS empfiehlt 14 %."
              />
            </div>
          </details>
        </StepCard>

        <!-- existing -->
        <StepCard
          step="04"
          title="Bestand"
          subtitle="Anlagen, die schon in Betrieb sind"
        >
          <div class="space-y-2">
            <SystemCard
              v-for="system in existing"
              :key="system.id"
              :item="system"
              kind="existing"
              :open="system.id === lastAdded"
              @remove="removeSystem(system)"
              @duplicate="duplicate(system)"
              @extend="addExtension(system)"
            />
          </div>
          <button
            type="button"
            class="btn-ghost mt-3 w-full"
            @click="addSystem('existing')"
          >
            <Plus class="h-4 w-4" /> Bestandsanlage hinzufügen
          </button>
        </StepCard>

        <!-- options -->
        <StepCard
          step="05"
          title="Optionen"
          subtitle="Mögliche Anlagen und Erweiterungen, mit Kosten"
        >
          <template #aside>
            <button
              v-if="anyActive"
              type="button"
              class="text-xs text-brand hover:underline"
              @click="allOff"
            >
              alle aus
            </button>
          </template>
          <div class="space-y-2">
            <SystemCard
              v-for="system in optionSystems"
              :key="system.id"
              :item="system"
              kind="option"
              :open="system.id === lastAdded"
              @remove="removeSystem(system)"
              @duplicate="duplicate(system)"
              @extend="addExtension(system)"
            />
            <SystemCard
              v-for="ext in project.extensions"
              :key="ext.id"
              :item="ext"
              kind="extension"
              :systems="project.systems"
              :open="ext.id === lastAdded"
              @remove="removeExtension(ext)"
              @duplicate="duplicate(ext, true)"
            />
          </div>
          <div class="mt-3 grid gap-2 sm:grid-cols-2">
            <button
              type="button"
              class="btn-ghost"
              @click="addSystem('option')"
            >
              <Plus class="h-4 w-4" /> Mögliche neue Anlage
            </button>
            <button
              type="button"
              class="btn-ghost"
              :disabled="!project.systems.length"
              @click="addExtension(project.systems[0])"
            >
              <Plus class="h-4 w-4" /> Erweiterung
            </button>
          </div>
        </StepCard>
      </div>

      <div id="ergebnis" class="lg:col-span-7">
        <div class="space-y-4">
          <ScenarioResults />
          <Assumptions />
          <ChatExport />
        </div>
      </div>
    </div>

    <!-- mobile: summary of the scenario -->
    <a
      v-if="result?.scenario && !ready"
      href="#ergebnis"
      class="fixed inset-x-3 bottom-3 z-20 flex items-center gap-3 rounded-xl border border-line bg-surface/95 px-4 py-2.5 text-sm shadow-lg backdrop-blur lg:hidden"
      @click.prevent="toResults"
    >
      <span class="label-mono">Szenario</span>
      <span
        class="num font-semibold"
        :class="result.scenario.firstYear < 0 ? 'text-grid' : 'text-brand'"
      >
        {{ eur(result.scenario.firstYear) }}/J.
      </span>
      <span class="num text-muted">{{ years(result.scenario.payback) }}</span>
      <ArrowDown class="ml-auto h-4 w-4 text-muted" />
    </a>
  </main>
</template>

<script setup>
import { computed, h, ref } from 'vue'
import {
  ArrowDown,
  Check,
  MessageSquare,
  Download,
  MapPin,
  Plus,
  Save,
  Search,
  Upload,
} from 'lucide-vue-next'

import ChatExport from '../components/scenarios/ChatExport.vue'
import ConsumptionCard from '../components/scenarios/ConsumptionCard.vue'
import ScenarioResults from '../components/scenarios/ScenarioResults.vue'
import SystemCard from '../components/scenarios/SystemCard.vue'
import BetaBadge from '../components/ui/BetaBadge.vue'
import NumberField from '../components/ui/NumberField.vue'
import StepCard from '../components/ui/StepCard.vue'
import { useScenarios } from '../composables/useScenarios.js'
import { newExtension, newId, newSystem } from '../functions/scenarios/model.js'
import { buildReport } from '../functions/scenarios/report.js'
import { copyText } from '../lib/clipboard.js'
import { PVGIS_FIRST_YEAR, PVGIS_LAST_YEAR } from '../lib/api.js'
import { eur, years } from '../lib/format.js'

const {
  project,
  storage,
  result,
  ready,
  exportProject,
  importProject,
  findLocation,
  consumptionReport,
} = useScenarios()

const weatherYears = Array.from(
  { length: PVGIS_LAST_YEAR - PVGIS_FIRST_YEAR + 1 },
  (_, i) => PVGIS_LAST_YEAR - i,
)

const query = ref('')
const locationMessage = ref('')
const search = async () => {
  locationMessage.value = ''
  try {
    await findLocation(query.value)
  } catch (e) {
    locationMessage.value = e.message
  }
}

const existing = computed(() =>
  project.systems.filter((s) => s.kind === 'existing'),
)
const optionSystems = computed(() =>
  project.systems.filter((s) => s.kind === 'option'),
)
const anyActive = computed(() =>
  [...optionSystems.value, ...project.extensions].some((i) => i.active),
)

const lastAdded = ref(null)
const addSystem = (kind) => {
  const n = project.systems.filter((s) => s.kind === kind).length + 1
  const system = newSystem(kind, {
    name: kind === 'existing' ? `Anlage ${n}` : `Neue Anlage ${n}`,
    cost: kind === 'option' ? 8000 : 0,
  })
  project.systems.push(system)
  lastAdded.value = system.id
}
const addExtension = (system) => {
  const ext = newExtension(system.id, { name: 'Erweiterung' })
  project.extensions.push(ext)
  lastAdded.value = ext.id
}
const copyOf = (item) => {
  const copy = JSON.parse(JSON.stringify(item))
  copy.id = newId(item.systemId ? 'ext' : 'sys')
  copy.name = `${item.name} (Kopie)`
  copy.roofs = copy.roofs.map((roof) => ({ ...roof, id: newId('roof') }))
  if ('active' in copy && item.kind !== 'existing') copy.active = false
  return copy
}
const duplicate = (item, isExtension = false) => {
  const copy = copyOf(item)
  ;(isExtension ? project.extensions : project.systems).push(copy)
  lastAdded.value = copy.id
}
const removeSystem = (system) => {
  project.systems.splice(project.systems.indexOf(system), 1)
  project.extensions = project.extensions.filter(
    (e) => e.systemId !== system.id,
  )
}
const removeExtension = (ext) =>
  project.extensions.splice(project.extensions.indexOf(ext), 1)
const allOff = () => {
  for (const item of [...optionSystems.value, ...project.extensions])
    item.active = false
}

const onImport = async (event) => {
  const file = event.target.files?.[0]
  if (!file) return
  try {
    if (confirm('Aktuelle Szenarien durch die Datei ersetzen?'))
      importProject(await file.text())
  } catch (e) {
    alert(e.message)
  }
  event.target.value = ''
}

const chatCopied = ref(false)
const copyForChat = async () => {
  const text = buildReport({
    project,
    consumptionReport: consumptionReport.value,
    result: result.value,
  })
  if (await copyText(text)) {
    chatCopied.value = true
    setTimeout(() => (chatCopied.value = false), 2000)
  } else {
    const panel = document.getElementById('chat-export')
    if (panel) {
      panel.open = true
      panel.scrollIntoView({ behavior: 'smooth' })
    }
  }
}

const toResults = () =>
  document.getElementById('ergebnis')?.scrollIntoView({ behavior: 'smooth' })

/** everything that is assumed or estimated, in one place */
const Assumptions = () => {
  const report = consumptionReport.value
  const items = [
    `Verbrauch: ${Math.max(0, Math.round(100 - report.estimatedShare))} % gemessen, ${Math.round(report.estimatedShare)} % geschätzt. ${report.method}`,
    `Erzeugung: PVGIS-Stundenwerte des Wetterjahres ${project.weatherYear} für den Standort, ${project.settings.systemLossPercent} % Systemverluste. Ein anderes Wetterjahr verschiebt die Ergebnisse um einige Prozent.`,
    'Verbrauch und Erzeugung werden über das Datum (Monat, Tag, Stunde) zusammengelegt. Messjahr und Wetterjahr unterscheiden sich in der Regel.',
    'Alle Anlagen arbeiten hinter einem Netzanschluss zusammen: Der PV-Strom aller Anlagen deckt zuerst den Verbrauch, der Überschuss lädt die Speicher. Zusammengeschlossene Speicher werden wie ein gemeinsamer Speicher gerechnet (Summe der Kapazitäten und Leistungen). Ein eigener Speicher lädt nur den Überschuss seiner Anlage und deckt danach, was sonst aus dem Netz käme (vereinfacht ohne Lastspitzen innerhalb der Stunde).',
    'Jede Anlage wird von ihrem eigenen Wechselrichter begrenzt (AC-Leistung). Die Einspeisung wird nach dem Anteil an der PV-Leistung der Stunde auf die Anlagen verteilt und mit deren Vergütung bezahlt.',
    'Innerhalb der Stunde rechnet das Modell „Lastverteilung“ von PVTools (Lastspitzen, Wechselrichter-Wirkungsgrad, Speicherverluste).',
    `Wirtschaftlichkeit: Strompreis ${project.settings.gridPriceCt} ct/kWh mit ${project.settings.priceIncreasePercent} % Steigerung pro Jahr, Einspeisevergütung konstant bis zum eingetragenen Wechseljahr je Anlage, Startjahr ${project.settings.startYear}, Modul-Alterung ${project.settings.degradationPercent} % pro Jahr, Betrachtung über ${project.settings.years} Jahre. Ohne Finanzierung, Steuern, Ersatz des Wechselrichters oder Speichers (außer als laufende Kosten).`,
  ]
  return h('details', { class: 'card p-4 sm:p-5' }, [
    h(
      'summary',
      { class: 'cursor-pointer font-display text-base font-semibold' },
      'Annahmen & Schätzungen',
    ),
    h(
      'ul',
      { class: 'mt-3 list-disc space-y-1.5 pl-5 text-xs text-muted' },
      items.map((text) => h('li', text)),
    ),
  ])
}
</script>
