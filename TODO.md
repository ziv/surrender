# Tasks

Details that can still be added to the model, roughly in order of how much each
would bring it closer to what Street View shows.

Everything here is fixed and belongs to the city. Cars, people and anything else
that moves stay out of the model. Imagery is only looked at and measured, never
used as a texture or stored.

## Buildings

- [ ] **Hand specs for more buildings.** 31 of the 126 buildings in the junction
      site are sculpted by hand against Street View
      (`sites/junction/specs.json`); the rest get an automatic facade.
  - [x] The 20 buildings that face Dizengoff Street (east arm) and King George
        Street within about 120 m of the junction.
  - [ ] The buildings further along both streets, and those on the side streets
        (Tchernichovsky, Bograshov, Hisin and the others).
  - [ ] Several faces were hidden by trees or seen from one side only; each
        spec says what was seen. King George 55 is blurred in Street View.
- [ ] **Dizengoff Center itself.**
  - [x] Dizengoff Street faces of both blocks: one ribbon of windows, the
        advertising boards on block A, the eight-sided windows and roof planting
        on block B, a guard rail on the roof.
  - [x] The tower stands on slanting struts above the podium roof.
  - [x] Entrances: the numbered gates mapped in OpenStreetMap (2 to 7, 9 and
        the tower's door) open as a row of glass doors under a canopy, each with
        its name. Their real look was seen only at a distance.
  - [ ] The ground-floor shops are generic bays; the tall dark glazing on King
        George and the curved shop window under block B are not modelled.
  - [ ] The far west end of block A, the north bridge and the office tower have
        not been seen up close.
  - [ ] The tower's real zigzag balcony pattern.
- [ ] **Tel Aviv balconies.** Balconies closed with plastic shutters, rounded
      International Style balconies, and the different kinds of railing.
      Rounded corners, railed or solid fronts and glazed-in stacks can now be
      placed by hand (`balconies` in a spec); automatic buildings still get the
      generic kind.
- [x] **What hangs on the facade.** Air-conditioning units, window grilles,
      shutter boxes and shop signs (shape and colour only, no text or logos).
  - [x] Air-conditioner outdoor units on brackets with a fan grille: under
        windows, on the front of closed balconies, and in columns with a duct
        on the walls between the windows.
  - [x] Shutters: slatted louvre panels, or roller shutters with a box over
        the window and the curtain at different heights.
  - [x] Window grilles: flat bars, bulging "belly" grilles, and guard rails
        across the lower part of a window, on the storeys within reach.
  - [x] Signs sticking out over the pavement on some shops (shape and colour).
  - [x] Seen in Street View and written into the specs: King George 51 (window
        rails), 53 (shuttered balcony, units on the side wall) and 56 (rails,
        shutters).
  - [ ] Everywhere else the mix is chosen by chance per building (`fittings`
        in a spec overrides it). Walk the streets and note what each building
        really has.
  - [ ] Which shops have a projecting sign is by chance too.
  - [ ] Not built: fabric awnings over balconies, laundry racks, satellite
        dishes, the ducts of single units, and the overhead cables that run
        from the wooden poles to the houses.
- [ ] **Roofs.** Solar water heaters and their panels, stair rooms, pergolas and
      antennas, placed by what the aerial photo shows instead of the generic roof
      items used today.
- [ ] **Ground floors.** This is most of what is seen from eye level.
  - [x] Every shop facade is cut into separate shops, each with its own fascia,
        glazing in a frame, door, and a sloping, striped or flat awning
        (`src/shopfront.js`). Open-fronted shops have a counter and a shutter
        box. A shop takes the colour of its sign.
  - [x] Hand-written shop rows (`shopfronts` in a spec) for what was seen in
        Street View: King George 48, 51, 51a, 53, 56, 60 and 62, and the two
        junction corners.
  - [x] Front doors: a door to the flats between the shops of a long front, a
        house-number plate and intercom at every door, and a gateway with a
        path where the door is behind a garden wall.
  - [ ] All other shop rows are filled in by chance. Walk King George south of
        no. 49 and north of no. 64, and the side streets.
  - [ ] The real ground floor is often taller than the storeys above; here it
        has the same height, so tall fascias are cut short.
  - [ ] Shops that the city's data puts behind a garden hedge (Dizengoff 46)
        need checking.
  - [ ] Arcades, shops down a few steps, and cafe terraces with fixed pergolas.

## Street

- [ ] **Signs.**
  - [x] Street-name plates, no-entry and no-turn signs, bus-stop flags and
        loading-zone signs, placed from OpenStreetMap and the city's layers
        (`tools/furniture.py`), and the tourist direction signs at the junction.
  - [ ] The city publishes no traffic-sign layer, so everything else (parking
        signs, pedestrian-crossing signs, signs on the signal posts) has to be
        read off Street View post by post. Only the junction corner is done.
  - [ ] Street-name plates stand on their own posts; many real ones are fixed to
        building corners or lamp posts.
- [ ] **Street furniture.**
  - [x] Hydrants, recycling bins, the notice board and scooter bays from the
        city; bicycle stands from OpenStreetMap; benches, bins, stands and a
        poster stand seen in Street View near the junction.
  - [ ] Benches and bins are in no open layer. Only those seen from the survey
        positions are in (4 benches, 3 bins); walk the rest of both streets.
  - [ ] Drinking fountains: the city's layer has none inside the site.
- [ ] **Shop signs.**
  - [x] The shop's name on its sign band, from OpenStreetMap, with the sign's
        colours where Street View showed them (11 shops). Lettering only: logos
        are not reproduced.
  - [ ] Most shops along both streets are not named in OpenStreetMap, and shops
        change; the Street View names are from 2019 to 2022.
  - [ ] Signs that are not flat on the wall: projecting signs, lettering on
        glass, awning prints.
- [ ] **Pavement details.** Painted cycle lanes, tactile paving at crossings,
      dropped kerbs, manhole covers and drain gratings.
- [ ] **Overhead infrastructure.** Power and telecom cables between poles and
      buildings, and signal arms over the carriageway.
- [ ] **Fences and walls.** Yard fences, gates, and retaining walls where the
      terrain makes a step in the ground.

## Vegetation

- [ ] **Trees by real species and size.** The site has 369 trees. Check whether
      the municipality publishes a tree layer with species, height and crown
      width, and tell the ficus trees of the avenue apart from palms and young
      trees.
- [ ] **Gardens.** Shrubs, planters and lawns in the front yards.

## Look

- [x] **Materials.** Interlocking paving in its different patterns, asphalt with
      patches and wear, peeling plaster on old buildings.
  - [x] Four paving patterns (herringbone, staggered bond, squares, slabs), one
        per block of pavement.
  - [x] Asphalt with cracks and worn areas, and repair patches and trench cuts
        laid along the roads.
  - [x] Peeling plaster as a `peel` level of the wall material.
  - [ ] Which block has which paving is only known for the slabs in front of
        the Center; the others take the patterns in turn. Look at each block in
        Street View and name its pattern in `site.json` (`surface.paving`).
  - [ ] Which buildings peel is chosen by chance. Mark the ones that really do
        with `peel` in `specs.json`.
  - [ ] The repair patches are placed by chance, not where they are.
  - [ ] Other surfaces: tactile paving at the crossings, manhole covers and
        drain gratings, tree pits.
- [x] **Lighting.** Times of day from the real position of the sun, and a night
      mode with street lamps and lit windows.
  - [x] Date and time control; sun direction, colour and sky follow the sun's
        real position over the site.
  - [x] Night: lamp light on the ground and the walls around every street
        lamp, lit windows and shop windows, glowing shop signs.
  - [ ] Lamp light does not cast shadows and passes through walls: a courtyard
        behind a building near a lamp is lit too.
  - [ ] Lit shop windows are a plain glow; they do not light the pavement in
        front of them, and nothing is seen inside.
  - [ ] Traffic signals show red only; no moon or stars in the sky.
  - [ ] The exported glTF has no lights in it (daytime model only).

## Extent

- [ ] **A wider detailed area.** Full detail exists only around the junction.
      Carry it along Dizengoff Street as far as Dizengoff Square.

## Suggested order

1. ~~Hand specs for the buildings that face the two streets, and Dizengoff
   Center.~~ Done for the first 20 buildings and the Center's street faces.
2. ~~Signs and street furniture, and names on the shop signs.~~ Done from the
   open layers and for what was seen at the junction.
3. ~~Ground floors: real shopfronts, awnings and entrances.~~ Done for the
   shop rows seen at the junction; the rest are generated.
4. ~~The look: materials and lighting.~~ Done; what is approximate is listed
   under Look.
5. The rest, as needed.
