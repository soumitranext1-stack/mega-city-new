# MEGA CITY — Milestone 1 Design Specification

**Identity:** Original modern 3D open-world life simulation and business sandbox centered on the **Master Craftsman** loop (discover -> analyze -> gather -> manufacture -> inspect -> sell). Sunlit, optimistic contemporary architecture with warm limestone, brushed brass accents, glazed towers, leafy boulevards, and craft workshops—distinctly grounded and non-violent.

---

## 1. Visual Asset Design Plan

### Art Direction & Lighting Mood
- **Palette:** Warm late-morning daylight ("Golden Civic Modernism"). Cool sky azure (`#7EB5E6` zenith fading to `#DCEAF4` horizon), warm architectural sun key (`#FFF0D4`), cool sky/warm pavement `HemisphereLight`, architectural neutrals (limestone `#D9D2C5`, charcoal asphalt `#2F3338`, slate glass `#35536B`, weathered brick `#9C5C47`, natural oak `#B28455`), and focused accent cues (workshop terracotta/amber `#D4822A`, transit teal `#1F7A8C`, brushed brass `#C5A25D`).
- **Atmosphere:** Continuous horizon fog (`FogExp2` matched to `#DCEAF4` horizon sky) over extended terrain rings and coastal headland silhouettes so outdoor streets never terminate against an empty void.
- **Silhouette Hierarchy:** Every major structure and actor is built across three scales using composite `THREE.Group` geometry (no primitive-only boxes or capsules):
  1. Primary silhouette (massing, podiums, gabled/sawtooth roofs, human torso/limbs).
  2. Secondary read (curtain-wall setbacks, awnings, balconies, vehicle greenhouses, wheels, hair/clothing layers).
  3. Accent details (mullions, doorway jambs, rooftop mechanical penthouses, HVAC units, signage fascias, headlights, watches, apron straps, benches, bollards).
- **Procedural vs. Production Assets:** All Milestone 1 assets are 100% zero-dependency procedural 3D meshes and synthesized `CanvasTexture` PBR maps so the playable prototype runs instantaneously with zero 404s. `ASSET_MANIFEST.json` catalogs every active procedural module and its future production GLB/texture replacement target.

---

## 2. City Environment Asset List (6 Districts)

Playable core: `240m x 240m` divided into a `6 x 6` grid of `40m x 40m` streaming chunks, ringed by extended distant hills, waterfront bay, and skyline silhouettes out to `480m`.

| District | Grid Zone | Signature Assets | Interactive Landmark |
| --- | --- | --- | --- |
| **1. Downtown Financial District** | North-West | Stepped glass curtain-wall skyscrapers, stone podiums, sky terraces, rooftop spires/helipads, corporate plaza planters | Meridian Exchange Tower |
| **2. Commercial Shopping District** | North-East | Mid-rise glazed retail blocks, cantilevered striped awnings, illuminated canvas signboards, outdoor café tables, bus shelter | Harborfront Arcade |
| **3. Central Park & Civic Plaza** | Center | Two-tier stone fountain, curved timber-and-steel benches, radial limestone walkways, pergola pavilion, multi-tier ornamental trees, flowerbeds | Founder's Plaza Fountain |
| **4. Artisan Workshop & Industrial** | South-West | Sawtooth-roof Artisan Workshop HQ, roll-up steel bay doors with solid jambs, timber lumber racks, outdoor joinery workbench, silos & storage warehouse, loading apron | Master Craftsman Workshop |
| **5. Residential Neighbourhood** | South-East | Modern brick & stucco townhouses, recessed balconies with steel railings, gabled/flat parapets, courtyard hedges, streetlamp rows | Alder Street Residences |
| **6. Luxury Terrace District** | North & East Edge | Cantilevered white-concrete & teak villas, infinity terrace pools, glass balustrades, sculpted cypress trees, coastal promenade | Crestview Terrace |

### Street Network & Urban Furniture
- Dual-lane `12m`-wide asphalt boulevards with `3.5m` elevated sidewalks (`+0.12m` Y-offset to prevent Z-fighting), beveled curbs, dashed lane dividers, stop lines, zebra crosswalks, and concrete medians.
- Reusable modular street props (instanced where `> 20` copies):
  - Curved LED streetlights (base flange, tapered shaft, cantilevered luminaire arm, emissive diffuser).
  - Brushed-steel bollards & pedestrian safety posts.
  - Slatted oak & matte-iron park benches.
  - Cylindrical stainless-steel litter bins.
  - Traffic signal gantries with 3-aspect housings.
  - Glass-and-anodized-aluminum transit shelter.
  - Composite sedans, SUVs, delivery vans, and electric utility trucks (animated lane traffic + parked bay vehicles).
  - Multi-part deciduous trees and columnar park trees with per-instance scale (`±15%`) and tint variation.

---

## 3. Realistic Player Character Design Specification

**Original Protagonist — "The Apprentice Craftsperson"**
- **Height / Scale:** `1.78m` tall, 7.5-head realistic humanoid proportion, bottom-center pivot at `y = 0` flush with sidewalk/ground.
- **Skeletal Hierarchy (Animation-Ready Rig):**
  - `Root` -> `Hips` (`y = 0.94m`)
    - `Spine` -> `Chest` -> `Neck` -> `Head` (jawline, cheek planes, brow ridge, nose bridge, ears, recessed eyes with iris/sclera, sculpted hair cap + fringe)
    - `LeftShoulder` -> `LeftUpperArm` -> `LeftForearm` -> `LeftHand` (palm + thumb + curled finger block)
    - `RightShoulder` -> `RightUpperArm` -> `RightForearm` -> `RightHand`
    - `LeftHip` -> `LeftThigh` -> `LeftShin` -> `LeftFoot` (rubber outsole, leather upper, toe cap, heel tab)
    - `RightHip` -> `RightThigh` -> `RightShin` -> `RightFoot`
- **Clothing & Material Contrast:**
  - Tailored slate-teal canvas overshirt with rolled sleeves & collar (matte fabric, `roughness: 0.85`).
  - Waxed saddle-brown leather workshop apron with crossed shoulder straps, front tool pocket & brushed-brass buckle (`roughness: 0.52` leather vs `0.24 / metalness: 0.92` brass).
  - Charcoal work chinos (`roughness: 0.88`).
  - Two-tone leather & cream-rubber sneakers (`roughness: 0.45` upper / `0.85` sole).
  - Brushed stainless-steel wristwatch on left wrist (`metalness: 0.9`, `roughness: 0.2`).
- **Procedural Animations (Distance-Synced, Zero Skating):**
  - `Idle`: subtle diaphragm breathing, shoulder drop, gentle head glance.
  - `Walk`: sinusoidal distance-synced stride, opposite arm swing, elbow bend, hip sway & vertical bob.
  - `Run`: deeper forward torso lean, accelerated knee drive, wider arm pump, dynamic camera FOV kick.
  - `Turn`: subtle roll/bank lean proportional to angular velocity.
  - `Interact`: right-arm reach forward with torso twist.
  - `Work` (ready for Milestone 3 workbench): alternating downward crafting rhythm.
- **NPC Pedestrians:** Built from the same modular humanoid rig with varied skin tones, hair styles, heights (`0.94x`–`1.06x`), and role palettes (Architect, Shopkeeper, Commuter, Woodworker).

---

## 4. PBR Material & Texture Plan

All textures are power-of-two procedural `CanvasTexture` assets adhering strictly to `SRGBColorSpace` for albedo/emissive maps and linear `NoColorSpace` for normal/roughness/metalness/AO maps, with maximum anisotropic filtering enabled.

| Material | Maps Generated | Resolution Tier | Roughness / Metalness | Usage |
| --- | --- | --- | --- | --- |
| **Asphalt Road** | Albedo (aggregate wear + subtle oil darkening), Normal/Bump, Roughness | `512px` | `0.86` / `0.02` | Boulevards, avenues, intersections |
| **Sidewalk Limestone** | Albedo (expansion-joint paving grid + warm grain), Bump, Roughness | `512px` | `0.82` / `0.0` | Walkways, civic plaza |
| **Architectural Concrete** | Albedo (formwork tie-holes + panel seams), Bump, Roughness | `512px` | `0.85` / `0.02` | Podiums, curbs, luxury villas |
| **Curtain-Wall Glass** | Albedo (anodized mullions + spandrel bands + interior blind depth), Roughness, Metalness, Emissive | `1024px` (hero) | `0.08–0.38` / `0.65–0.9` | Downtown skyscrapers & retail glazing |
| **Masonry Brick** | Albedo (running bond + mortar color variation), Bump, Roughness | `512px` | `0.90` / `0.0` | Workshop, residential townhouses |
| **Natural Oak / Teak** | Albedo (directional grain + plank seams), Bump | `512px` | `0.62` / `0.0` | Lumber racks, benches, villa cladding, awning trim |
| **Painted Metal** | Shared PBR scalar + clearcoat on vehicles | — | `0.22–0.38` / `0.55–0.8` | Car paint, storefront frames, awnings |
| **Stainless Steel / Brass** | Shared PBR scalar | — | `0.20–0.28` / `0.92` | Street fixtures, railings, workshop hardware |
| **Leather & Fabric** | Shared PBR scalar (`sheen` optional on GPU) | — | `0.52` leather / `0.88` fabric | Character clothing, apron, NPC outfits |
| **Plastic & Ceramic** | Shared PBR scalar | — | `0.36` plastic / `0.18` ceramic | Bins, planters, fountain basin |
| **Park Grass & Foliage** | Albedo (organic blade speckling), Bump | `512px` | `0.92` / `0.0` | Central park lawns, residential hedges |
| **Contact Shadow Disc** | Radial alpha gradient | `128px` | Unlit `transparent`, `depthWrite: false` | Grounding beneath player, NPCs, vehicles |

*(Note: 2048px textures are intentionally reserved for future imported GLB hero landmarks in Milestone 3+; no 4K textures are used anywhere.)*

---

## 5. Mobile Optimization Plan

- **Landscape-First Presentation:** Full-viewport 16:9+ layout with portrait detection overlay instructing mobile players to rotate horizontally. Attempts `screen.orientation.lock('landscape')` safely inside user gesture where supported.
- **Chunk-Based World Streaming:** `6 x 6` grid (`40m x 40m` chunks). Only chunks within the active streaming radius (`Low`: 1-chunk ring / `~60m`, `Balanced`: 2-chunk ring / `~100m`, `High`: full city) remain visible in the scene graph.
- **Draw Call & Memory Discipline:**
  - `THREE.InstancedMesh` for repeated streetlights, trees, bollards, benches, and foliage clusters.
  - Shared material & geometry registries (zero duplicate material compilation).
  - Pre-allocated math helpers (`_vec3`, `_mat4`, `_quat`) inside the render loop for zero GC stutter.
- **Adaptive Graphics Presets (`Auto`, `Low`, `Balanced`, `High`):**
  - `Low`: `dpr = 1.0`, shadows off, reduced chunk radius, simplified pixel budget (30 FPS fallback for older Android phones).
  - `Balanced`: `dpr <= 1.5`, single `1024px` directional shadow map tightly fitted around player, 2-chunk streaming radius.
  - `High`: `dpr <= 2.0`, single `2048px` directional shadow map, full city streaming visibility.
- **Software-WebGL Guard (`isSoftwareGl`):** Detects CPU renderers (`SwiftShader`, `llvmpipe`, `WARP`) from the GL renderer string and disables multi-pass effects / shadows while keeping the identical scene geometry, layout, lighting intensities, and `RoomEnvironment` IBL reflections, paced with `afterDraw()`.
- **Lighting Budget:** 1 directional key sun light (sole shadow caster), 1 `HemisphereLight`, 0 unshadowed dynamic `PointLight` overload in outdoor daylight (storefront signs & streetlamps use emissive surfaces).
- **UI Rendering Hygiene:** Zero CSS `backdrop-filter` / `backdrop-blur` over the live WebGL canvas; React HUD updates throttled to `<= 10 Hz` outside the 60 Hz Three.js loop.
