# Bilder

Så hanteras bilder på sajten. Originalen ligger i `public/images/`, och ett skript gör lätta WebP-versioner i flera bredder som sajten visar.

## Det som sker av sig självt

`pnpm dev` och `pnpm build` kör `scripts/optimize-images.mjs` först. Det gäller även Netlify, så en bild som lagts i `public/images/blog-images/` får sina varianter vid nästa bygge.

Skriptet:

- räknar ett innehållsmärke (hash) per original och hoppar över bilder som inte ändrats, så en körning utan nyheter tar någon sekund
- byter ut varianterna om du ersätter en bild med samma filnamn
- tar bort varianter vars original är borttaget eller omdöpt
- skriver `src/data/image-manifest.json`, som `responsiveImage()` läser

Varianter som skapas vid bygget på Netlify hamnar inte i repot. Vill du ha dem incheckade, kör skriptet lokalt och committa (se nedan).

## Manuell rutin för en ny bild

1. **Exportera originalet** 1920 till 2048 px brett. Använd PNG för skärmbilder och grafik, JPG (kvalitet 85 till 90) för foton. Större än 2048 px behövs inte.
2. **Döp filen** med gemener och bindestreck, till exempel `smart-home-hub.jpg`. Inga mellanslag eller å, ä, ö.
3. **Lägg den** i `public/images/` (valfri undermapp), eller `public/images/blog-images/` för blogg.
4. **Kör** `pnpm images`. Det skapar WebP i `public/images/optimized/` och uppdaterar manifestet.
5. **Titta på resultatet** i `public/images/optimized/`. Kvaliteten är inställd på 85 och ska se likadan ut. Är en bild ovanligt tung, exportera originalet mindre och kör igen.
6. **Koppla in den:**
   - Omslagsbilder i frontmatter (`heroImage`, `ogImage`, `secondaryImage`) anger originalets sökväg, till exempel `/images/smart-home-hub.jpg`. Sajten väljer själv rätt variant, och case använder originalet för delning i sociala medier.
   - Bilder i komponenter använder `responsiveImage(src, sizes)` från `src/utils/images.ts`.
   - Bilder som skrivs direkt i markdown pekar du ut för hand mot en optimerad fil, helst som `<img>` med `srcset` från manifestet.
7. **Committa** originalet, `public/images/optimized/` och `src/data/image-manifest.json`.

## Delningsbilder för blogginlägg

Varje inlägg med omslagsbild får en egen bild i 1200 × 630 när sajten byggs, `/og/<inlägg>.jpg`. Den beskärs från mitten av `heroImage`, så håll motivet nära mitten på höjden. Förstör beskärningen motivet, till exempel i en teckning med tom yta runt om, skriv `shareImageFit: contain` i inläggets frontmatter. Då visas hela bilden, och sidorna fylls med färgen i bildens övre vänstra hörn.

## Specialfall

- `og-image.png` och mappen `favicon/` hoppas över.
- Om den största WebP-varianten blir större än originalet tas den bort och originalet används i den storleken (`useOriginal` i manifestet).
- Bilder smalare än 2048 px får sin egen bredd som största variant.
