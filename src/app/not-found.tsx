import type { Metadata } from "next";
import Link from "next/link";
import { SITE_ORIGIN } from "@/lib/config";

export const metadata: Metadata = {
  title: "404 – Nie znaleziono strony | Wielki Trebusz · Świadek Dziejów",
  description:
    "Szukana strona w symulatorze Wielki Trebusz 3D nie istnieje. Wróć na poligon oblężniczy lub przejdź do portalu Świadek Dziejów.",
  robots: {
    index: false,
    follow: false,
    googleBot: {
      index: false,
      follow: false,
    },
  },
};

const RECOVERY_LINKS = [
  {
    href: "/",
    internal: true,
    tag: "Symulator 3D",
    title: "Wielki Trebusz — Poligon Oblężniczy",
    desc: "Wróć do interaktywnej rekonstrukcji średniowiecznej blidy (RK4).",
  },
  {
    href: `${SITE_ORIGIN}/`,
    internal: false,
    tag: "Portal główny",
    title: "Świadek Dziejów — Strona główna",
    desc: "Wszystkie interaktywne mapy, symulacje, filmy i eseje w jednym miejscu.",
  },
  {
    href: `${SITE_ORIGIN}/historia-polski/grunwald/`,
    internal: false,
    tag: "Historia Polski",
    title: "Wielka Wojna z Zakonem i Grunwald 1410",
    desc: "Poznaj epokę przełomu między machinami oblężniczymi a artylerią prochową.",
  },
  {
    href: `${SITE_ORIGIN}/artykuly-historyczne/polska-za-kazimierza-wielkiego-reformy-zamki-akademia-krakowska`,
    internal: false,
    tag: "Esej źródłowy",
    title: "Polska za Kazimierza Wielkiego — zamki i reformy",
    desc: "Przeczytaj esej źródłowy o budowie murowanych warowni i obronności Królestwa.",
  },
  {
    href: "https://atlas.swiadek-dziejow.pl/?event=grunwald",
    internal: false,
    tag: "Atlas 3D",
    title: "Bitwa pod Grunwaldem na Globusie 3D",
    desc: "Prześledź kampanię 1410 roku i twierdze państwa zakonnego na żywej mapie.",
  },
  {
    href: "https://www.youtube.com/watch?v=sAvimujndDU",
    internal: false,
    tag: "YouTube",
    title: "Film: Polska za Kazimierza Wielkiego",
    desc: "Obejrzyj dokument na oficjalnym kanale YouTube Świadek Dziejów.",
  },
] as const;

export default function NotFoundPage() {
  return (
    <div className="min-h-[100dvh] bg-[#08070a] text-[#f3ede2] flex flex-col justify-between">
      <header className="border-b border-[#d4a054]/20 bg-[#08070a]/90 px-4 py-3 sm:px-6">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-3">
          <a
            href={`${SITE_ORIGIN}/`}
            className="inline-flex min-h-[44px] items-center gap-2.5 rounded-xl border border-[#d4a054]/30 bg-[#120e0b] px-3 py-2 text-sm font-semibold text-[#f3ede2] transition hover:border-[#f0c878] hover:text-[#f0c878]"
          >
            <span
              aria-hidden="true"
              className="font-mono-brand flex h-7 w-7 items-center justify-center rounded-md bg-[#d4a054] text-xs font-extrabold text-[#08070a]"
            >
              SD
            </span>
            <span>Świadek Dziejów</span>
          </a>

          <Link
            href="/"
            className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-[#d4a054] px-4 py-2 text-xs font-extrabold tracking-wider text-[#08070a] uppercase transition hover:bg-[#f0c878]"
          >
            Otwórz Wielki Trebusz 3D
          </Link>
        </div>
      </header>

      <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-10 sm:px-6 sm:py-14">
        <div className="archival-frame rounded-2xl bg-[#110d0a] p-6 sm:p-8">
          <p className="font-mono-brand text-xs font-bold tracking-[0.18em] text-[#d4a054] uppercase">
            Błąd 404 · Poza zasięgiem blidy
          </p>
          <h1 className="font-serif-brand mt-2 text-2xl font-extrabold text-[#f3ede2] sm:text-4xl">
            Nie znaleziono wskazanej karty poligonu
          </h1>
          <p className="mt-3 max-w-2xl text-sm leading-relaxed text-[#c2b7a6] sm:text-base">
            Adres, pod który trafił pocisk, nie istnieje lub został przeniesiony.
            Wybierz jedną z poniższych ścieżek, aby wrócić do symulatora 3D lub
            pozostałych projektów historycznych Świadka Dziejów.
          </p>

          <nav
            aria-label="Ścieżki powrotu do ekosystemu Świadka Dziejów"
            className="mt-7 grid grid-cols-1 gap-3 sm:grid-cols-2"
          >
            {RECOVERY_LINKS.map((item) =>
              item.internal ? (
                <Link
                  key={item.title}
                  href={item.href}
                  className="group flex min-h-[48px] flex-col justify-between rounded-xl border border-[#d4a054]/30 bg-[#161310] p-4 transition hover:border-[#f0c878] hover:bg-[#1c1712]"
                >
                  <span className="font-mono-brand text-[10.5px] font-bold tracking-[0.14em] text-[#4ecdc4] uppercase">
                    {item.tag}
                  </span>
                  <span className="font-serif-brand mt-1 text-base font-bold text-[#f3ede2] group-hover:text-[#f0c878]">
                    {item.title}
                  </span>
                  <span className="mt-1 text-xs leading-relaxed text-[#c2b7a6]">
                    {item.desc}
                  </span>
                </Link>
              ) : (
                <a
                  key={item.title}
                  href={item.href}
                  className="group flex min-h-[48px] flex-col justify-between rounded-xl border border-[#d4a054]/25 bg-[#161310] p-4 transition hover:border-[#f0c878] hover:bg-[#1c1712]"
                >
                  <span className="font-mono-brand text-[10.5px] font-bold tracking-[0.14em] text-[#d4a054] uppercase">
                    {item.tag}
                  </span>
                  <span className="font-serif-brand mt-1 text-base font-bold text-[#f3ede2] group-hover:text-[#f0c878]">
                    {item.title}
                  </span>
                  <span className="mt-1 text-xs leading-relaxed text-[#c2b7a6]">
                    {item.desc}
                  </span>
                </a>
              )
            )}
          </nav>
        </div>
      </main>

      <footer className="border-t border-white/10 px-4 py-4 text-center text-xs text-[#9e9383]">
        Świadek Dziejów · Historia oparta na źródłach, kronikach i weryfikowalnej fizyce
      </footer>
    </div>
  );
}
