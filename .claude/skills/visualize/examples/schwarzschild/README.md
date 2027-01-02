# The edge of a black hole

A five-step interactive lesson for a distant observer looking at a thin disk in Schwarzschild spacetime. Use **Play** to follow the narration or select individual steps. Drag vertically on the sky view to change the angle. In **Scale** and **Try it**, drag horizontally or use **Tune** to change mass. **Evidence** shows the assumptions, source fragments and the reference cases.

```sh
node examples/schwarzschild/build.mjs
node --test examples/schwarzschild/model.test.mjs
node scripts/check-studio.mjs dist/schwarzschild.html --evidence --shots examples/schwarzschild/shots
```

The standalone page uses WebGL 2. The sky view integrates null rays numerically in each orbital plane and samples the first two crossings of a thin equatorial disk. The star backdrop, colors, glow and motion illustrate the geometry. The scale view separately shows areal radius. The numerical lesson rounds the solar coefficient to 2.95 km before multiplication. It assumes a nonrotating, uncharged black hole.

The independent comparison table covers ten masses at three elevations under each preset. Additional tests check capture, escape, the conserved quantity at closest approach and disk membership of both labels. The benchmark is available for expert review as `schwarzschild`. See [enrollment](../../trust/README.md) before making a public endorsement.

[NASA Science](https://science.nasa.gov/universe/black-holes/anatomy/) provides the anatomy and [MIT lecture 12, slide 15](https://web.mit.edu/8.286/www/slides18/lec12-euf18-slides.pdf#page=16) the rounded radius calculation. The full source snapshots and browser screenshots stay local. Regeneration of a signed release requires independent access to the sources, new evidence checks, fresh screenshots and corresponding signatures.
