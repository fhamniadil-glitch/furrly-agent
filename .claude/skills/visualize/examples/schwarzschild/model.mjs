// Nonrotating, uncharged black hole. Round the solar coefficient before scaling,
// following MIT 8.286 Lecture 12, slide 15. Mass in solar units, distance in km.
export function simModel({mass, elevation}) {
  return {mass,elevation, radiusKm:Number((2.95 * mass).toFixed(2))};
}
