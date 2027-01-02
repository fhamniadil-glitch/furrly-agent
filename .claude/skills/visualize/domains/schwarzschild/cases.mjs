export function horizonScale() {
  // Distances in km, using the rounded slide coefficient. Values tabulated
  // separately from the lesson implementation. Viewing angle cannot affect R.
  return [14.75,29.5,44.25,59,73.75,88.5,103.25,118,132.75,147.5].flatMap((radiusKm,i)=>
    [5,45,85].map(elevation=>({params:{mass:5*(i+1),elevation},expected:{radiusKm}})));
}
