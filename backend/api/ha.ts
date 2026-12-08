import {RequestHandler} from "express";

/**
 * Access to the long-term statistics of Home Assistant (energy sensors).
 *
 * As a Home Assistant add-on the Supervisor provides SUPERVISOR_TOKEN and the
 * API at ws://supervisor/core/websocket. Outside of Home Assistant set HA_URL
 * (e.g. http://homeassistant.local:8123) and HA_TOKEN (long-lived token).
 */
const token = process.env.SUPERVISOR_TOKEN || process.env.HA_TOKEN || ""
const wsUrl = process.env.SUPERVISOR_TOKEN
    ? "ws://supervisor/core/websocket"
    : (process.env.HA_URL || "").replace(/^http/, "ws").replace(/\/$/, "") + "/api/websocket"

export const haAvailable = () => Boolean(token && (process.env.SUPERVISOR_TOKEN || process.env.HA_URL))

/** sends the commands over one websocket connection, returns their results */
const haCommands = (commands: object[]): Promise<any[]> =>
    new Promise((resolve, reject) => {
        const WS = (globalThis as any).WebSocket
        if (!WS) return reject(new Error("WebSocket wird von dieser Node-Version nicht unterstützt"))
        const ws = new WS(wsUrl)
        const results: any[] = new Array(commands.length)
        let pending = commands.length
        const timer = setTimeout(() => {
            ws.close()
            reject(new Error("Home Assistant antwortet nicht"))
        }, 120000)
        const fail = (error: Error) => {
            clearTimeout(timer)
            ws.close()
            reject(error)
        }
        ws.onerror = () => fail(new Error("Verbindung zu Home Assistant fehlgeschlagen"))
        ws.onmessage = (event: any) => {
            const message = JSON.parse(String(event.data))
            if (message.type === "auth_required") {
                ws.send(JSON.stringify({type: "auth", access_token: token}))
            } else if (message.type === "auth_invalid") {
                fail(new Error("Anmeldung bei Home Assistant fehlgeschlagen"))
            } else if (message.type === "auth_ok") {
                commands.forEach((command, i) => ws.send(JSON.stringify({...command, id: i + 1})))
            } else if (message.type === "result") {
                if (!message.success) return fail(new Error(message.error?.message || "Fehler von Home Assistant"))
                results[message.id - 1] = message.result
                if (--pending === 0) {
                    clearTimeout(timer)
                    ws.close()
                    resolve(results)
                }
            }
        }
    })

const ENERGY_UNITS = ["Wh", "kWh", "MWh", "GWh"]

export const haStatus: RequestHandler = (_req, res) => {
    res.json({available: haAvailable()})
}

/** energy statistics (sum) that can be used for the consumption */
export const haStatisticIds: RequestHandler = async (_req, res) => {
    if (!haAvailable()) return res.status(404).json({message: "Home Assistant nicht verbunden"})
    try {
        const [list] = await haCommands([{type: "recorder/list_statistic_ids", statistic_type: "sum"}])
        res.json(
            (list || [])
                .filter((s: any) => ENERGY_UNITS.includes(s.statistics_unit_of_measurement))
                .map((s: any) => ({
                    id: s.statistic_id,
                    name: s.name || s.statistic_id,
                    unit: s.statistics_unit_of_measurement,
                })),
        )
    } catch (error: any) {
        res.status(502).json({message: error.message})
    }
}

/** hourly changes in kWh: {id: [{start, change}]} */
export const haStatistics: RequestHandler = async (req, res) => {
    if (!haAvailable()) return res.status(404).json({message: "Home Assistant nicht verbunden"})
    const ids = req.body?.ids
    const days = Math.min(Math.max(Number(req.body?.days) || 365, 1), 3 * 366)
    if (!Array.isArray(ids) || !ids.length || ids.some((id) => typeof id !== "string")) {
        return res.status(400).json({message: "ids fehlen"})
    }
    const end = new Date()
    end.setMinutes(0, 0, 0)
    const start = new Date(end.getTime() - days * 86400000)
    try {
        const [data] = await haCommands([{
            type: "recorder/statistics_during_period",
            start_time: start.toISOString(),
            end_time: end.toISOString(),
            statistic_ids: ids,
            period: "hour",
            types: ["change"],
            units: {energy: "kWh"},
        }])
        const result: Record<string, {start: number, change: number | null}[]> = {}
        for (const id of ids) {
            result[id] = (data?.[id] || []).map((row: any) => ({
                start: typeof row.start === "number" ? row.start : Date.parse(row.start),
                change: row.change ?? null,
            }))
        }
        res.json({start: start.toISOString(), end: end.toISOString(), data: result})
    } catch (error: any) {
        res.status(502).json({message: error.message})
    }
}
