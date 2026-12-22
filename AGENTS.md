# Zoom Hide: how this codebase fits together

Browser hide-and-seek on one continuous zoom from a forest canopy to an atomic nucleus.
One searcher; hiders get 2 minutes to pick a zoom level, stick a blank white mannequin
on a surface, pose it and paint it to match (inspired by paint-to-hide games such as Meccha Chameleon).

Stack: TypeScript, Vite, three 0.188 (WebGL2, no React), Cloudflare Worker + two SQLite Durable Objects.

- `src/shared`: level metadata and the wire protocol. The contract between client and server.
- `src/client/engine`: camera rig, compositor, texture bakers, noise (`kit.ts`, `glsl.ts`). Read `types.ts` first.
- `src/client/levels/NN-name.ts`: one diorama per zoom level, default export is a `LevelFactory`.
- `src/client/character`: the paintable body. `src/client/ui`: DOM screens. `src/client/audio`: procedural sound.
- `src/client/game`: glue. `src/worker`: lobby directory and rooms.

## The zoom
Each level is a separate scene with its own units. Plate = disc radius 10 at y≈0, +Y up. The next level's plate sits at
`anchor` and covers only radius 0.5 there (RATIO 20). `z = 3.2` means level 3, a fifth of the way to level 4.

**The player can only zoom.** The camera looks along one fixed line (yaw 0.5 rad, pitch 54 degrees, `rig.ts`) at the single point
where all the nested anchors meet. No panning, no turning. Only the paint close-up leaves the line, and it keeps the direction.

**Every scale is always there. Nothing may fade, dissolve, swap or change colour as a function of zoom.** Level n+1 is
composited into level n as real geometry with a border (`rim`) that is fixed in level n+1's own space; while it is far away a
photograph of it (taken from the same direction, with its own children nested in it) stands in, and is exchanged while it is a
few dozen pixels wide. Each level has one constant grade (`look`), applied to its own pixels. Colour at the rim is
corrected towards the parent automatically (`World.measure`), but that only fixes averages: the artwork has to match.
So what a level shows between `rim.inner` and `rim.outer`, and beyond, must continue the parent's surface at that spot: same material,
hue, brightness, light direction, height and direction of grain. And the middle of a plate, shrunk to a spot, must look natural lying
in its parent. A `cutout` level draws only its object, no ground or background, and its parent shows around it.
Never use `localZoom`, camera distance or `unitsPerPixel` to change what is visible.

## Rules for levels
1. **Deterministic.** Use `ctx.rng()` and `kit` noise only; never `Math.random` or Date. Landmarks are identical at every quality.
   Quality only changes tessellation, texture size and small filler. Draw filler randomness after landmarks, or from a second
   `mulberry32`, so counts never shift landmark positions.
2. **Views to support.** The fixed direction only, distance 26 (fov 42 landscape; fov 54 on upright phones) down to 1.3, always centred on the
   anchor; nested in the parent it is seen from up to 500. Detail must therefore be densest around the anchor: textures and geometry
   within ~1 unit of it are seen from distance 1.3 and must stay crisp (no blur, no stretched texels, no visible facets). At distance 26 the
   frame reaches ~30 units out. Nothing may stand between the camera and the anchor at any distance.
3. **Hiding places.** Bodies are ~1 unit tall mannequins, any orientation, stuck to any surface. Each plate needs varied nooks, clutter
   of body-like size (0.4..2 units), and at least 5 distinct colour regions so painting is interesting. Not everything the same green.
   Surfaces must not wander: anything a body can sit on is static (ambient sway of tiny things, drifting motes and glows is good).
4. `pickables` are raycast on tap: keep under ~60k triangles in total; use invisible proxy meshes for heavy instances (`visible=false`
   still raycasts). The proxy must hug the visible surface within ~0.05.
5. **Budget (high).** <= 600k triangles, <= 70 draw calls, <= 48 MB textures; low quality about a quarter. Instance and merge.
   Bake procedural textures once with `bakePBR`/`bakeTexture`; keep per-frame fragment work modest (no full-screen raymarching).
   Avoid large stacks of transparent overdraw. Build should take < 1.5 s on a laptop.
6. Look: physically plausible PBR, one strong key light with shadows, coloured fill, environment reflections, atmospheric depth,
   macro + meso + micro detail, imperfection. Photoreal/scientific-render quality (think BBC macro cinematography, then
   David Goodsell / Drew Berry molecular films). Never flat-shaded primitives. HDR emissives bloom above `bloomThreshold`.
7. Use FogExp2 if you want fog, thin enough not to tint the plate; the engine rescales density while arriving. Leave the clear area around the anchor (radius ~1.2)
   gently flat, uncluttered in its inner 0.5, and visually interesting so players notice it.
8. Exposure: a white (0.8 albedo) matte body in your light should end up around 1.0 scene-linear at look.exposure 1; no blown-out or
   murky plates. Bodies use MeshStandard-style lighting, so every level (even atoms) needs real lights/environment.

## The journey (hand-off contract)
Story: forest → clearing → mossy log → one green leaf → its skin → its cells → a chloroplast → thylakoid membrane →
light-harvesting protein → the magnesium in a chlorophyll → its nucleus.

| level | plate shows | at its anchor sits (the next level) | dominant palette |
|---|---|---|---|
| 0 canopy | dense mixed forest from the air, river, mist, rocks, autumn patches | a small sunlit clearing: green-gold grass, tiny boulders and a brown log | greens, amber, slate river |
| 1 clearing | grassy forest glade: ferns, boulders, trunks at rim, fallen mossy log, flowers, stream edge | the top of the fallen log: moss green over red-brown bark | warm greens, grey stone, brown |
| 2 log | the log's top, moss cushions, mushrooms, lichen, bark ridges, snail | one broad bright-green leaf (sprout) lying on the moss, filling the patch | emerald moss, russet, cream |
| 3 leaf | the single fresh leaf, whole blade fills most of the plate over dark blurred moss; midrib, veins, dew drops, ladybird, nibbled hole, small blemishes | plain blade between veins: mid green, faint cell texture, glossy | lime to deep green, red accent |
| 4 skin | jigsaw epidermis, stomata, trichome hairs, wax, huge dew domes, pollen grains, mite | translucent epidermal window with green honeycomb cells beneath | jade, gold pollen, glassy |
| 5 cells | cut-open mesophyll: thick cell walls as polygonal chambers, vacuoles, nucleus, many chloroplast lozenges | one vivid green lens-shaped chloroplast | translucent aqua, emerald, violet nucleus |
| 6 chloroplast | inside the opened chloroplast: stacks of grana coins, stroma lamellae bridges, starch grains, DNA loops, lipid globules | top disc of one granum: dark-green studded sheet | deep green, amber, pearl |
| 7 membrane | lipid bilayer sheet seen from above, studded with photosystems, ATP synthase rotors, cytochrome, antenna | one green trimeric protein lump (light harvester) | teal lipids, orange, magenta, green |
| 8 protein | the light-harvesting complex: alpha-helix ribbons, side-chain spheres, chlorophyll plates, carotenoids | a flat green chlorophyll ring with a bright magnesium centre | green, coral, gold, soft blue |
| 9 atoms | porphyrin ring as glowing, solid-looking atoms and bonds: carbon, nitrogen, hydrogen, central magnesium, electron-density surfaces | the magnesium atom's bright core, a point of warm light in haze | graphite, blue, white, warm core |
| 10 nucleus | packed cluster of protons (warm) and neutrons (cool) as textured, trembling quantum spheres in a luminous probability haze | none | ember red, ice blue, indigo |

## Checking your work
`node scripts/shot.mjs [--size 960x540] [--q 0|1|2] shots/<you> z=3 z=3.3 z=3.6 z=3.85 z=4` renders exactly what players see. View the images
(`python3 scripts/sheet.py sheet.jpg a.jpg b.jpg` makes a contact sheet). Software GL: `ms` is not representative, `calls`/`tris` are.
`node scripts/smooth.mjs 3 5` compares each zoom step with the previous frame magnified and flags pops and colour shifts.
Run `npx tsc --noEmit` before finishing. Only touch the files you own.
