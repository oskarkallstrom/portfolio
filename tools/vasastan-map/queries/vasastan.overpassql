[out:json][timeout:300][bbox:59.336,18.028,59.354,18.068];
(
  way["building"];
  relation["building"];
  relation["type"="building"];
  way["building:part"];
  relation["building:part"];
  way["highway"];
  way["leisure"~"^(park|garden|playground|pitch|recreation_ground)$"];
  relation["leisure"~"^(park|garden)$"];
  way["landuse"~"^(grass|recreation_ground|cemetery|meadow|village_green|forest)$"];
  relation["landuse"~"^(grass|recreation_ground|cemetery)$"];
  way["natural"~"^(water|wood|scrub|grassland)$"];
  relation["natural"="water"];
  way["waterway"];
  way["place"="square"];
);
out geom qt;
