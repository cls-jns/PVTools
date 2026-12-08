import regressionDb from '../regression.json'
import { evaluateProject } from './evaluate.js'

// runs all simulations of the scenario planner off the main thread
self.onmessage = ({ data }) => {
  try {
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
