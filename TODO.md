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
  - [ ] Entrances (recessed doorways, the passage under the bridges).
  - [ ] The far west end of block A, the north bridge and the office tower have
        not been seen up close.
  - [ ] The tower's real zigzag balcony pattern.
- [ ] **Tel Aviv balconies.** Balconies closed with plastic shutters, rounded
      International Style balconies, and the different kinds of railing.
      Rounded corners, railed or solid fronts and glazed-in stacks can now be
      placed by hand (`balconies` in a spec); automatic buildings still get the
      generic kind.
- [ ] **What hangs on the facade.** Air-conditioning units, window grilles,
      shutter boxes and shop signs (shape and colour only, no text or logos).
- [ ] **Roofs.** Solar water heaters and their panels, stair rooms, pergolas and
      antennas, placed by what the aerial photo shows instead of the generic roof
      items used today.
- [ ] **Ground floors.** Shopfronts with awnings, columns and entrance yards.
      This is most of what is seen from eye level.

## Street

- [ ] **Signs.** Traffic sign posts, street name signs and direction signs. A
      round sign part already exists (`roundSign`) but is hardly used.
- [ ] **Street furniture.** Bins, bicycle racks, bicycle-share stations, drinking
      fountains, advertising columns, and more benches (there is one today).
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

- [ ] **Materials.** Interlocking paving in its different patterns, asphalt with
      patches and wear, peeling plaster on old buildings.
- [ ] **Lighting.** Times of day from the real position of the sun, and a night
      mode with street lamps and lit windows.

## Extent

- [ ] **A wider detailed area.** Full detail exists only around the junction.
      Carry it along Dizengoff Street as far as Dizengoff Square.

## Suggested order

1. ~~Hand specs for the buildings that face the two streets, and Dizengoff
   Center.~~ Done for the first 20 buildings and the Center's street faces.
2. Signs and street furniture, which are small jobs.
3. Ground floors: real shopfronts, awnings and entrances.
4. The rest, as needed.
