import {RequestHandler} from "express";
import {promises as fs} from "fs";
import * as path from "path";

/**
 * Stores the project of the scenario planner on the server, so it is the same
 * on every device. Only active when DATA_DIR is set (the Home Assistant
 * add-on uses /data, which is kept across updates and part of backups).
 */
const dataDir = process.env.DATA_DIR || ""
const file = () => path.join(dataDir, "scenarios.json")

export const storageAvailable = () => Boolean(dataDir)

export const loadScenarios: RequestHandler = async (_req, res) => {
    if (!storageAvailable()) return res.status(404).json({message: "Kein Speicher"})
    try {
        res.type("json").send(await fs.readFile(file(), "utf8"))
    } catch (error: any) {
        if (error.code === "ENOENT") return res.json(null)
        res.status(500).json({message: error.message})
    }
}

export const saveScenarios: RequestHandler = async (req, res) => {
    if (!storageAvailable()) return res.status(404).json({message: "Kein Speicher"})
    try {
        await fs.mkdir(dataDir, {recursive: true})
        const tmp = file() + ".tmp"
        await fs.writeFile(tmp, JSON.stringify(req.body))
        await fs.rename(tmp, file())
        res.json({ok: true})
    } catch (error: any) {
        res.status(500).json({message: error.message})
    }
}
