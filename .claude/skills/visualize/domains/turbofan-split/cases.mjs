export function fanSplit() {
  // Tabulated whole percent results of this teaching curve only.
  return [35,52,61,68,72,75,78,80,82,83].map((fanPushPct,i)=>({
    params:{bypassRatio:i+1,throttlePct:90},expected:{fanPushPct,corePushPct:100-fanPushPct},
  }));
}
