// Data-only trusted capabilities shared by exploration and validation.
const catalog = {
  mesh: {
    engine:"A", strategy:"literal", primitives:["pitch circles","tooth profiles","shafts","angular motion"],
    entities:["motor","pinion","driven","load"], controls:["driverTeeth","drivenTeeth","inputRpm","inputTorqueNm"],
    readings:["outputRpm","outputTorqueNm"], hint:"Motion 1/120× · Drag to orbit",
    channels:[
      ["pitch radii","driverTeeth drivenTeeth","computed"],
      ["angular velocity","inputRpm outputRpm","computed"],
      ["shaft and tooth finish","motor load","illustrative"],
    ],
  },
  flow: {
    engine:"A", hybrid:true, strategy:"behavioral", primitives:["arrival events","single service point","waiting line","response curve"],
    entities:["clients","gate","queue","workers"], controls:["arrival","capacity"], readings:["rho","waitMs"],
    hint:"Drag to orbit · Select a station",
    channels:[
      ["sample arrivals and completions","arrival capacity","simulated"],
      ["steady-state curve","rho waitMs","computed"],
      ["lane positions","clients gate queue workers","illustrative"],
    ],
  },
  weights: {
    evidence: { version:2 },
    engine:"A", hybrid:true, strategy:"structural", primitives:["source nodes","weighted arcs","normalized matrix","output vector"],
    entities:["query","keys","softmax","output"], controls:["focus","temperature","affinity"],
    readings:["w0","w1","w2","w3","peakWeight","entropy","outputVal"],
    hint:"Drag to orbit · Synthetic illustrative weights",
    channels:[
      ["arc thickness and matrix bars","w0 w1 w2 w3","computed"],
      ["focus sharpness and spread","peakWeight entropy","computed"],
      ["weighted output vector","outputVal","computed"],
      ["token bank arrangement","query keys softmax output","illustrative"],
    ],
  },
  feedback: {
    evidence: { version:2, domain:"pid-control" },
    engine:"A", hybrid:true, strategy:"behavioral", primitives:["spatial actuator","setpoint marker","time-response curve","control components"],
    entities:["setpoint","controller","actuator","sensor"], controls:["kp","ki","kd","target"],
    readings:["damping","overshootPct","steadyError","settlingS"],
    hint:"Drag to orbit · Watch closed-loop tracking",
    channels:[
      ["carriage motion and response curve","kp ki kd target","simulated"],
      ["damping and overshoot","damping overshootPct","computed"],
      ["steady-state offset and settling","steadyError settlingS","computed"],
      ["rail and actuator housing","setpoint controller actuator sensor","illustrative"],
    ],
  },
  orbit: {
    engine:"A", strategy:"literal", primitives:["sphere","circular path","parabolic path","velocity comparison"],
    entities:["body","orbit","well"], controls:["massEarth","radiusEarth"], readings:["escapeKmS","orbitKmS"],
    hint:"Paths in body radii · 600× time",
    channels:[
      ["relative velocity","escapeKmS orbitKmS","computed"],
      ["ideal paths in radius units","radiusEarth","computed"],
      ["surface and markers","body orbit well","illustrative"],
    ],
  },
  curve: {
    engine:"C", strategy:"mathematical", primitives:["parameter sweep","shared value axis","inspection cursor"],
    entities:["origin","primary","secondary"], controls:["x"], readings:["y","z"],
    hint:"Inspect the curve · Adjust the sliders",
    channels:[
      ["horizontal position","x","computed"],["vertical positions","y z","computed"],
    ],
  },
  topology: {
    engine:"C", strategy:"structural", primitives:["nodes","directed edges"],
    entities:[],controls:[],readings:[],channels:[],hint:"Scroll to zoom · Click to inspect",
  },
};

export function visualCapabilities(){
  return structuredClone(catalog);
}
