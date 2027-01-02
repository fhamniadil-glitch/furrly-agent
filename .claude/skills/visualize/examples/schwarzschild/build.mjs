#!/usr/bin/env node
// Standalone HTML Studio builder for "schwarzschild" (3D Physical CAD Studio).
//
//   node build.mjs [--out <page.html>]
//
import { createRequire } from "node:module";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildMode } from "../../scripts/lib/presentation.mjs";
import { studioPage } from "../../src/studio/director.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(HERE,"../..");
const { buildSync } = createRequire(new URL("../../package.json", import.meta.url))("esbuild");

const outArg = process.argv.indexOf("--out");
const out = outArg > 0 ? resolve(process.argv[outArg + 1]) : join(REPO_ROOT, "dist", "schwarzschild.html");

// Automatically embed offline Kokoro narration when voice.json exists beside build.mjs
const voicePath = join(HERE, "voice.json");
const evidence = JSON.parse(readFileSync(join(HERE, "evidence.json"), "utf8"));
const VOICE = !process.argv.includes("--no-voice") && existsSync(voicePath) ? JSON.parse(readFileSync(voicePath, "utf8")) : null;

const modelSrc = readFileSync(join(HERE, "model.mjs"), "utf8");

const mode = buildMode(process.argv);
const bundleRes = buildSync({
  define: { DUAL_VIEW: JSON.stringify(Boolean(mode)) },
  entryPoints: [join(HERE, "scene.mjs")],
  bundle: true,
  write: false,
  format: "iife",
  platform: "browser",
  target: ["es2022"],
  minify: true,
  nodePaths: [join(REPO_ROOT, "node_modules")],
});
const engineBundle = bundleRes.outputFiles[0].text;

const steps = [
  ["Light","Where does the light come from?",
    "A black hole lets no light escape from inside its event horizon. The light here comes from outside, where hot gas swirls in a brilliant disk. Some black holes have no such disk.",
    14,"disk","Hot orbiting gas"],
  ["Shadow","The shadow and the horizon",
    "Look at the dark patch in the middle. Some rays fall in. Others bend around the black hole. Together these effects make a shadow larger than the event horizon.",
    38,"shadow","Apparent shadow"],
  ["Lensing","How can we see behind it?",
    "The arch above the shadow is another view of the disk. Gravity bends light from the far side toward us. Open Tune and raise the viewing angle to look down on the disk.",
    9,"arc","Light from the far side"],
  ["Scale","How large is the horizon?",
    "Now switch to a scale drawing of the horizon. For a black hole with no spin or charge, each solar mass adds about two point nine five kilometers to its radius. Change the mass and watch the circle grow.",
    20,"radius","Horizon radius"],
  ["Try it","Double the mass",
    "Start with ten solar masses. Double the mass in Tune. What happens to the horizon radius? The dashed circle marks the starting size.",
    20,"radius","Horizon radius"],
].map(([tab,title,narration,elevation,target,label],i)=>({
  tab,title,narration,sim:{elevation},camera:{preset:i>=3?"scale":"sky"},
  ...(i===4 ? {variant:"stellar"} : i===3 ? {variant:"heavy"} : {}),
  callouts:[{target,label,place:"right"}],
}));
steps.at(-1).tryOut={
  prompt:"Set the mass to 20 Suns. What radius do you get?",
  checkSrc:"s => s.mass === 20",
  successText:"About 59 km. Double the mass, double the radius.",
};
const html = studioPage({
  ...(mode ? { engine: "A", mode } : {}),
  title:"The edge of a black hole", about:"Schwarzschild model · Illustrative light",
  sceneId:"schwarzschild",themeDefault:"dark",hint:"Drag to adjust the view · Tune to change mass",
  steps,engineBundle,modelSrc,voice:VOICE,evidence:evidence.draft ? null : evidence,
  variants:[{name:"stellar",label:"10 Suns",defaults:{mass:10,elevation:14}},
    {name:"heavy",label:"30 Suns",defaults:{mass:30,elevation:14}}],
  controls:[{id:"mass",label:"Mass",min:5,max:50,step:5,unit:" M☉"},
    {id:"elevation",label:"View above disk",min:5,max:85,step:1,unit:"°"}],
  telemetry:[{id:"mass",label:"Mass",formatSrc:"s => s.mass+' M☉'"},
    {id:"radiusKm",label:"Horizon",formatSrc:"s => '≈ '+s.radiusKm+' km'"},
    {id:"elevation",label:"View",formatSrc:"s => s.elevation+'°'"}]
});
mkdirSync(dirname(out),{recursive:true});
writeFileSync(out,html);
console.log(out);
