<template>
  <details id="chat-export" class="card p-4 sm:p-5" :open="open">
    <summary class="cursor-pointer font-display text-base font-semibold">
      Daten exportieren & für Chat kopieren
    </summary>
    <p class="mt-2 text-xs text-muted">
      Alle Eingaben, die Datenbasis des Verbrauchs (gemessen/geschätzt) und die
      Ergebnisse als Text, z. B. um sie in einem Chat mit einer KI zu
      besprechen. Stundenwerte sind nicht enthalten, Monatswerte schon. Die
      Stundenwerte gibt es als eigene CSV-Datei.
    </p>
    <div class="mt-3 flex flex-wrap gap-2">
      <button type="button" class="btn-primary text-xs" @click="copy">
        <component :is="copied ? Check : Copy" class="h-3.5 w-3.5" />
        {{ copied ? 'Kopiert' : 'In Zwischenablage kopieren' }}
      </button>
      <button type="button" class="btn-ghost text-xs" @click="download">
        <Download class="h-3.5 w-3.5" /> Als Datei (.md)
      </button>
      <button
        type="button"
        class="btn-ghost text-xs"
        :disabled="hourlyBusy"
        title="Verbrauch je Stunde (gemessen/geschätzt) und PV-Erzeugung je Anlage, für Excel/LibreOffice. Wieder importierbar als Verbrauch (CSV)."
        @click="hourly"
      >
        <Table class="h-3.5 w-3.5" /> Stundenwerte (.csv)
      </button>
      <span class="num ml-auto self-center text-xs text-muted">
        {{ text.length.toLocaleString('de-DE') }} Zeichen
      </span>
    </div>
    <p v-if="hourlyError" class="mt-2 text-xs text-grid">{{ hourlyError }}</p>
    <p v-if="failed" class="mt-2 text-xs text-grid">
      Kopieren wurde vom Browser blockiert. Text unten markieren (Strg+A im
      Feld) und kopieren.
    </p>
    <textarea
      ref="area"
      readonly
      class="input mt-3 h-64 resize-y font-mono text-[11px] leading-snug"
      :value="text"
      @focus="$event.target.select()"
    />
  </details>
</template>

<script setup>
import { computed, ref } from 'vue'
import { Check, Copy, Download, Table } from 'lucide-vue-next'

import { useScenarios } from '../../composables/useScenarios.js'
import { buildReport } from '../../functions/scenarios/report.js'
import { copyText } from '../../lib/clipboard.js'

defineProps({ open: { type: Boolean, default: false } })

const { project, consumptionReport, result, exportHourly } = useScenarios()

const hourlyBusy = ref(false)
const hourlyError = ref('')
const hourly = async () => {
  hourlyBusy.value = true
  hourlyError.value = ''
  try {
    await exportHourly()
  } catch (e) {
    hourlyError.value = `Stundenwerte: ${e.message}`
  } finally {
    hourlyBusy.value = false
  }
}

const text = computed(() =>
  buildReport({
    project,
    consumptionReport: consumptionReport.value,
    result: result.value,
  }),
)

const copied = ref(false)
const failed = ref(false)
const area = ref(null)

const copy = async () => {
  failed.value = false
  if (await copyText(text.value)) {
    copied.value = true
    setTimeout(() => (copied.value = false), 2000)
  } else {
    failed.value = true
    area.value?.focus()
  }
}

const download = () => {
  const url = URL.createObjectURL(
    new Blob([text.value], { type: 'text/markdown' }),
  )
  const a = document.createElement('a')
  a.href = url
  a.download = `pvtools-szenarien-${new Date().toISOString().slice(0, 10)}.md`
  a.click()
  URL.revokeObjectURL(url)
}
</script>
