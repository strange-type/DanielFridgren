---
title: När routern vakar över mormor
description: >-
  Tekniken för att övervaka äldre via WiFi är både billig och nästan redo. Ger
  det bättre omsorg eller optimerar vi bort mänsklig närvaro?
pubDate: 2026-12-23
draft: false
lang: sv
author: Daniel Fridgren
tags:
  - vård
  - äldreomsorg
  - WiFi
  - AI
  - integritet
heroImage: /images/blog-images/nar-routern-vakar-over-mormor/heroImage.jpg
heroImageCaption: Stillbild ur RuViews demoläge
---
Jag sprang på ett <a href="https://github.com/ruvnet/ruview" target="_blank" rel="noopener noreferrer">GitHub repo</a> som gör det möjligt att avläsa vitalparametrar och rörelsemönster via WiFi, med hjälp av hårdvara som du kan köpa för omkring 300 kr. Den bakomliggande tekniken har funnits ett tag men nu börjar det bli ganska lätt att applicera. I princip vem som helst kan bygga ihop något relativt välfungerande med hjälp av detta repo och billig hårdvara.

Enkelt uttryckt använder det WiFi som en slags radar, och om man kopplar på med en lokal LLM kan man tolka mönster direkt på plats. Så saker som andningsmönster eller om man t.ex. beter sig annorlunda (eller om man faller såklart) kan detekteras. Till och med genomsnittspuls går att utläsa under vissa förhållanden. Det finns även tillämpningar som kombinerar med fler sensorer, t.ex. mikrofoner så att systemet även kan klassificera olika typer av ljud som t.ex. skrik, snarkningar, etc. för högre precision: t.ex. duns + stillhet är mer sannolikt ett fall, än en person som bara lägger sig ner för att göra en avslappningsövning. Jämfört med kameraövervakning är det en integritetsvinst. Den mesta av datan kan stanna lokalt.

<figure>
  <video controls muted loop playsinline preload="none" width="1280" height="602" poster="/videos/blog/ruview-demo.webp" aria-label="RuViews gränssnitt i demoläge: en person rör sig i ett rum, faller, och systemet visar Fall detected.">
    <source src="/videos/blog/ruview-demo.mp4" type="video/mp4" />
  </video>
  <figcaption>RuView i demoläge, här med falldetektering.</figcaption>
</figure>

Det är ganska lätt att se tillämpningarna inom vården, särskilt i äldreomsorg. Antalet äldre ökar, personalen gör det inte i samma takt, och med tanke på hur vi bygger och bor idag blir alternativet till övervakning med teknik ingen rolig historia. Så teknik av den här typen kommer införas oavsett vad man tycker och tänker om den. Demografin, i kombination med vår bild av vad möjliga lösningar kan tänkas vara, lämnar få andra alternativ: Tekniska lösningar är fortfarande sexigare än att ompröva vem som förväntas ta hand om vem, sexigare än frågor om ensamhet och varför så många bor ensamma överhuvudtaget.

Men en fråga att ställa uttryckligen är vad den här typen av teknik *får* ersätta och vad den verkligen inte *bör* ersätta. Tekniken i sig kan vara en av pusselbitarna i att göra något fundamentalt bättre. För en lösning som ger personalen ro att sitta ner för en pratstund hos en annan människa är en vinst. Men i en pressad verksamhet där tekniken frigör tid äts denna tid lätt upp av fler ärenden, och närvaron minskar. Mer effektivt på papperet blir det. Och det är lätt att fortsätta optimera så. Men det är till syvende och sist vi alla som ska leva i det samhälle vi bygger.
