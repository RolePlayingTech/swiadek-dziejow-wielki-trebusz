import type { Metadata } from "next";
import Script from "next/script";
import { BASE_PATH, CANONICAL_URL, SITE_ORIGIN } from "@/lib/config";
import WielkiTrebuszExperience from "@/components/WielkiTrebuszExperience";

export const dynamic = "force-static";

export const metadata: Metadata = {
  title: "Wielki Trebusz: Tajemnica Palca Spustowego (3D) | Świadek Dziejów",
  description:
    "Symulator średniowiecznej blidy 3D Świadka Dziejów. Ustaw kąt palca spustowego, zbadaj wahadło Lagrange’a (RK4) i skrusz mur zamku Zakonu.",
  alternates: {
    canonical: CANONICAL_URL,
  },
  robots: {
    index: true,
    follow: true,
    "max-image-preview": "large",
    "max-snippet": -1,
    "max-video-preview": -1,
    googleBot: {
      index: true,
      follow: true,
      "max-image-preview": "large",
      "max-snippet": -1,
      "max-video-preview": -1,
    },
  },
  openGraph: {
    title: "Wielki Trebusz: Tajemnica Palca Spustowego (3D) | Świadek Dziejów",
    description:
      "9 na 10 adeptów przy złym kącie żelaznego palca posyła 100-kilowy głaz we własne namioty. Opanuj fizykę średniowiecznej blidy w 3D!",
    url: CANONICAL_URL,
    siteName: "Świadek Dziejów",
    locale: "pl_PL",
    type: "website",
    images: [
      {
        url: `${SITE_ORIGIN}${BASE_PATH}/api/og`,
        width: 1200,
        height: 630,
        alt: "Wielki Trebusz: Tajemnica Palca Spustowego — Świadek Dziejów",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Wielki Trebusz: Tajemnica Palca Spustowego (3D) | Świadek Dziejów",
    description:
      "Odkryj tajemnicę żelaznego palca spustowego na końcu 16-metrowej dębowej belki średniowiecznej blidy 3D i rzuć wyzwanie znajomym!",
    images: [`${SITE_ORIGIN}${BASE_PATH}/api/og`],
  },
};

export default function WielkiTrebuszPage() {
  return (
    <>
      <WielkiTrebuszExperience />

      {/* Dostępne w SSR kompendium historyczne dla czytników ekranu, przeglądarek bez JS i indeksowania SEO */}
      <section
        aria-label="Kontekst historyczny, źródła i powiązane materiały Świadka Dziejów"
        className="sr-only"
      >
        <h2>
          Mechanika średniowiecznej blidy przeciwwagowej (Kowno 1362 – Bellifortis 1405)
        </h2>
        <p>
          Wielki Trebusz to interaktywna rekonstrukcja 3D średniowiecznej machiny
          oblężniczej oparta na równaniach Eulera–Lagrange’a potrójnego wahadła
          całkowanych metodą Rungego–Kutty 4. rzędu (RK4). Wymiary dębowej belki
          (15,9 m, przełożenie 5,0 : 1, oś na wysokości 11,4 m, wahliwa skrzynia o masie
          3–16 ton) nawiązują do traktatu <em>Bellifortis</em> Konrada Kyesera z ok. 1405 r.,
          rachunków podskarbiego malborskiego (<em>Marienburger Tresslerbuch</em> 1399–1409)
          oraz relacji Wiganda z Marburga o oblężeniu zamku w Kownie wiosną 1362 r.
        </p>

        <h2>Fakty źródłowe kontra mity o oblężeniu Malborka 1410</h2>
        <p>
          Wbrew kliszom filmowym latem 1410 roku pod Malborkiem armia Władysława Jagiełły
          nie ostrzeliwała zamku z trebuszy, lecz z ciężkiej artylerii prochowej (puszek i
          bombard), co zgodnie poświadczają <em>Roczniki</em> Jana Długosza oraz
          Kontynuator kroniki Jana z Posilge. Prawdziwa średniowieczna blida nie posiadała
          również poziomej belki zderzakowej — o kącie wyrzutu pocisku decydowało wygięcie
          kutego żelaznego palca spustowego na czubku długiego ramienia.
        </p>

        <h2>Powiązane rozdziały, filmy i mapy w ekosystemie Świadek Dziejów</h2>
        <ul>
          <li>
            <a href={`${SITE_ORIGIN}/`}>
              Portal główny Świadek Dziejów — filmy, mapy i symulacje historyczne
            </a>
          </li>
          <li>
            <a href="https://www.youtube.com/watch?v=sAvimujndDU">
              Film dokumentalny: Polska za Kazimierza Wielkiego — modernizacja, zamki i
              obronność Królestwa (YouTube @swiadek_dziejow)
            </a>
          </li>
          <li>
            <a href="https://www.youtube.com/@swiadek_dziejow">
              Oficjalny kanał YouTube Świadek Dziejów
            </a>
          </li>
          <li>
            <a href={`${SITE_ORIGIN}/historia-polski/grunwald/`}>
              Historia Polski: Wielka Wojna z Zakonem i bitwa pod Grunwaldem 1410
            </a>
          </li>
          <li>
            <a href={`${SITE_ORIGIN}/historia-polski/kazimierz-wielki/`}>
              Historia Polski: Polska Kazimierza Wielkiego — od drewnianej do murowanej
            </a>
          </li>
          <li>
            <a href={`${SITE_ORIGIN}/artykuly-historyczne`}>
              Artykuły i eseje historyczne Świadka Dziejów (krytyka źródeł i bibliografia)
            </a>
          </li>
          <li>
            <a
              href={`${SITE_ORIGIN}/artykuly-historyczne/polska-za-kazimierza-wielkiego-reformy-zamki-akademia-krakowska`}
            >
              Esej źródłowy: Polska za Kazimierza Wielkiego — reformy, sieć zamków i Akademia
              Krakowska
            </a>
          </li>
          <li>
            <a href="https://atlas.swiadek-dziejow.pl/?event=grunwald">
              Atlas Świata 3D: Kampania grunwaldzka 1410 na interaktywnym globusie
            </a>
          </li>
          <li>
            <a href={`${SITE_ORIGIN}/historia-technologii`}>
              Historia Technologii — przełomy inżynieryjne cywilizacji
            </a>
          </li>
          <li>
            <a href={`${SITE_ORIGIN}/milionerzy-1923`}>
              Milionerzy bez Chleba 1923 — symulator hiperinflacji marki polskiej
            </a>
          </li>
        </ul>
      </section>

      <Script
        src="https://app.mumro.io/api/website-analytics/script.js?p=wa_DRu7oiXMoXiW117JsnANN4fb"
        strategy="afterInteractive"
      />
    </>
  );
}
