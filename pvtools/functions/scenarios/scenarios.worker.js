import regressionDb from '../regression.json'
import { evaluateProject } from './evaluate.js'
import { activeOptionIds, resolveSetup } from './model.js'
import { simulateSetup } from './simulate.js'

// runs all simulations of the scenario planner off the main thread
self.onmessage = ({ data }) => {
  try {
    if (data.mode === 'hourly') {
      // the current scenario with the values of every hour (CSV export)
      const { hourly } = simulateSetup({
        ...data,
        setup: resolveSetup(data.project, activeOptionIds(data.project)),
        settings: data.project.settings,
        regressionDb,
        hourly: true,
      })
      self.postMessage({ result: hourly })
      return
    }
    const result = evaluateProject({
      ...data,
      regressionDb,
      onProgress: (done, total) =>
        self.postMessage({ progress: { done, total } }),
    })
    self.postMessage({ result })
  } catch (error) {
    self.postMessage({ error: error.message })
  }
}
