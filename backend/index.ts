import express from "express"
import cors from "cors"
import * as bodyParser from "body-parser"
import * as path from "path"
import {relayAPIRequest} from "./api/relay";
import {haStatisticIds, haStatistics, haStatus} from "./api/ha";
import {loadScenarios, saveScenarios} from "./api/storage";

/**
 * Setup some things so the frontend can communicate with the backend
 */
const app = express()

const ENV = process.env.NODE_ENV || 'development'

if (ENV === 'production') {
  app.use(cors({
    origin: `https://${process.env.APP_URL}`
  }))

} else {
  app.use(cors({
    origin: true
  }))
  
}


app.use(bodyParser.json({limit: "5mb"}))

/**
 * Open endpoints
 */
app.post("/relay", relayAPIRequest)

/**
 * Scenario planner: Home Assistant statistics and storage of the project.
 * Only active with SUPERVISOR_TOKEN / HA_URL + HA_TOKEN and DATA_DIR.
 */
app.get("/ha/status", haStatus)
app.get("/ha/statistic-ids", haStatisticIds)
app.post("/ha/statistics", haStatistics)
app.get("/scenarios", loadScenarios)
app.put("/scenarios", saveScenarios)

/**
 * Optional: serve the built frontend (Home Assistant add-on, one container)
 */
if (process.env.STATIC_DIR) {
  const staticDir = path.resolve(process.env.STATIC_DIR)
  app.use(express.static(staticDir))
  app.get("*", (_req, res) => res.sendFile(path.join(staticDir, "index.html")))
}

/**
 * Start server
 */
app.listen(process.env.REQUEST_PORT || 8082, () => {
  console.log("Server started with port: " + (process.env.REQUEST_PORT || 8082))
})
