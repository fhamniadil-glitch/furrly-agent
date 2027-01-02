// Re-exports the single authoritative PID RK4 integrator from src/spec/integrators.mjs.
export {
  HORIZON_S,
  DT,
  PLANT_DRAG,
  DISTURBANCE_RATIO,
  simulatePidResponse,
} from "../integrators.mjs";
