import Link from "next/link";
import { Candy, Check, Gift, Headphones, Percent, Star, Ticket } from "lucide-react";
import { COMPANY } from "@/lib/company";
import type { EventInclude, TicketEvent } from "@/contract/event";
import Penguin from "@/components/craciun/Penguin";
import TicketBox from "@/components/craciun/TicketBox";
import Countdown from "@/components/craciun/Countdown";
import PageChrome from "@/components/craciun/PageChrome";
import PayNotice from "@/components/craciun/PayNotice";
import { currentWave } from "@/contract/event";
import { xmFontVars } from "@/components/craciun/fonts";
import "@/app/petrecere-de-craciun/craciun.css";

const ICONS: Record<EventInclude["icon"], typeof Headphones> = {
  headphones: Headphones,
  candy: Candy,
  percent: Percent,
  gift: Gift,
  star: Star,
};

const SECTIONS = [
  { id: "sus", label: "Început", tone: "red" },
  { id: "include", label: "Ce include", tone: "light" },
  { id: "program", label: "Program", tone: "red" },
  { id: "bilete", label: "Bilete", tone: "light" },
  { id: "final", label: "Ne vedem pe gheață", tone: "red" },
] as const;

const TZ = "Europe/Bucharest";
const fmtTime = (iso: string) =>
  new Date(iso).toLocaleTimeString("ro-RO", { hour: "2-digit", minute: "2-digit", timeZone: TZ });
const fmtDay = (iso: string) =>
  new Date(iso).toLocaleDateString("ro-RO", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: TZ });
const fmtShort = (iso: string) =>
  new Date(iso).toLocaleDateString("ro-RO", { day: "numeric", month: "long", timeZone: TZ });
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** „Primele 15 bilete” / „Primele 50 de bilete” (în română, de la 20 în sus apare „de”). */
function cheapestFirst(seats: number | null): string {
  if (seats == null) return "Același preț pentru toate biletele.";
  if (seats === 1) return "Primul bilet e cel mai ieftin, apoi prețul crește.";
  const r = seats % 100;
  const de = r === 0 || r >= 20 ? "de " : "";
  return `Primele ${seats} ${de}bilete sunt cele mai ieftine, apoi prețul crește.`;
}

/** Puncte de zăpadă cu poziții fixe (aceleași pe server și în browser). */
function snow(count: number, seed: number) {
  let s = seed;
  const rnd = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  return Array.from({ length: count }, () => ({
    left: `${(rnd() * 100).toFixed(2)}%`,
    top: `${(rnd() * 80).toFixed(2)}%`,
    size: 3 + Math.round(rnd() * 5),
    o: (0.35 + rnd() * 0.6).toFixed(2),
  }));
}

function Snow({ seed }: { seed: number }) {
  return (
    <div className="xm-snow" aria-hidden="true">
      {snow(34, seed).map((d, i) => (
        <i key={i} style={{ left: d.left, top: d.top, width: d.size, height: d.size, opacity: Number(d.o) }} />
      ))}
    </div>
  );
}

function Sparkle({ className }: { className: string }) {
  return (
    <svg className={`xm-sparkle ${className}`} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 0 C13 8 16 11 24 12 C16 13 13 16 12 24 C11 16 8 13 0 12 C8 11 11 8 12 0 Z" />
    </svg>
  );
}

function Venue({ event }: { event: TicketEvent }) {
  if (event.venue) return <>{event.venue.name}, {event.venue.address}</>;
  return <>Locul exact îl anunțăm în curând</>;
}

/** Pagina petrecerii (mueve.ro). Primește evenimentul gata calculat (wave, stare vânzare). */
export default function CraciunLanding({ ev, plata }: { ev: TicketEvent; plata?: string }) {
  const wave = currentWave(ev);
  const open = ev.sales === "open" && wave !== null;
  // eslint-disable-next-line react-hooks/purity -- pagina e force-dynamic, ora serverului la cerere
  const ended = Date.now() >= Date.parse(ev.endsAt);
  const heroCta = open ? "Cumpără bilet" : ev.sales === "sold_out" ? "Bilete sold out" : "Vânzarea s-a încheiat";
  const start = fmtTime(ev.startsAt);
  const day = fmtShort(ev.startsAt);

  return (
    <main className={`xm ${xmFontVars}`}>
      <PageChrome sections={SECTIONS.map((s) => ({ ...s }))} />
      {plata === "anulat" ? <PayNotice /> : null}

      {/* 1. Hero */}
      <section id="sus" className="xm-sec xm-red xm-hero">
        <Snow seed={7} />
        <header className="xm-top">
          <div className="xm-when">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 2v20M3.3 7l17.4 10M3.3 17L20.7 7" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
            </svg>
            {day} • {ev.venue ? ev.venue.name : "Patinoar"} • Start {start}
          </div>
          <nav className="xm-nav" aria-label="Pagină">
            <a href="#include">Ce include</a>
            <a href="#program">Program</a>
            <a href="#bilete">Bilete</a>
          </nav>
        </header>

        <h1 className="xm-hero-title">
          <span className="xm-hero-big">{ev.title}</span>
          <span className="xm-hero-script">{ev.subtitle}</span>
        </h1>

        <div className="xm-hero-stage">
          <span className="xm-tag xm-tag-l">{ev.heroTags[0]}</span>
          <span className="xm-tag xm-tag-r">{ev.heroTags[1]}</span>
          <Sparkle className="s1" />
          <Sparkle className="s2" />
          <Sparkle className="s3" />
          <Sparkle className="s4" />
          <Penguin className="xm-penguin" />
          <a href="#include" className="xm-more">
            mai multe
            <br />
            detalii
            <svg viewBox="0 0 40 40" aria-hidden="true">
              <path d="M6 6 C 26 6, 34 14, 30 30 M22 24 L30 32 L36 22" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </a>
        </div>

        <a href="#bilete" className="xm-btn xm-btn-hero">
          <Ticket size={22} strokeWidth={2.6} aria-hidden="true" /> {heroCta}
        </a>
      </section>

      {/* 2. Ce include */}
      <section id="include" className="xm-sec xm-light">
        <div className="xm-wrap" data-reveal>
          <div className="xm-eyebrow">Ce include biletul</div>
          <h2 className="xm-h2">Un bilet. Cinci motive să vii.</h2>
          <ul className="xm-cards">
            {ev.includes.map((it) => {
              const Icon = ICONS[it.icon];
              return (
                <li key={it.title} className="xm-card">
                  <span className="xm-card-ico">
                    <Icon size={22} strokeWidth={2.2} aria-hidden="true" />
                  </span>
                  <h3>{it.title}</h3>
                  <p>{it.text}</p>
                </li>
              );
            })}
          </ul>
        </div>
      </section>

      {/* 3. Program */}
      <section id="program" className="xm-sec xm-red">
        <div className="xm-wrap" data-reveal>
          <div className="xm-eyebrow">Programul serii</div>
          <h2 className="xm-h2">Cum arată seara</h2>
          <ol className="xm-prog">
            {ev.program.map((p) => (
              <li key={p.title}>
                <div className="xm-prog-time">{p.time}</div>
                <h3>{p.title}</h3>
                {p.text ? <p>{p.text}</p> : null}
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* 4. Bilete */}
      <section id="bilete" className="xm-sec xm-light">
        <div className="xm-wrap xm-tickets" data-reveal>
          <div>
            <div className="xm-eyebrow">Bilete</div>
            <h2 className="xm-h2">Alege-ți biletul</h2>
            <p className="xm-lead">
              {ev.waves.length} wave-uri. {cheapestFirst(ev.waves[0].seats)}
            </p>
            <ul className="xm-waves">
              {ev.waves.map((w) => (
                <li key={w.id} className="xm-wave" data-status={w.status}>
                  <span className="xm-wave-name">{w.name}</span>
                  <strong>{w.priceBani / 100} lei</strong>
                  <span className="xm-wave-state">
                    {w.status === "current"
                      ? "Acum"
                      : w.status === "next"
                        ? "Urmează"
                        : ev.sales === "closed"
                          ? "Încheiat"
                          : "Vândut"}
                  </span>
                </li>
              ))}
            </ul>
            <div className="xm-eyebrow xm-eyebrow-sm">Biletul include</div>
            <ul className="xm-chips">
              {ev.includes.map((it) => (
                <li key={it.title}>
                  <Check size={14} strokeWidth={3} aria-hidden="true" /> {it.title}
                </li>
              ))}
            </ul>
          </div>
          <TicketBox event={ev} ended={ended} />
        </div>
      </section>

      {/* 5. Final + date firmă */}
      <section id="final" className="xm-sec xm-red xm-final">
        <Snow seed={23} />
        <Sparkle className="s5" />
        <Sparkle className="s6" />
        <div className="xm-final-inner" data-reveal>
          <Penguin className="xm-penguin-sm" />
          <h2 className="xm-final-title">
            {ended ? "Ne-am văzut pe gheață pe" : "Ne vedem pe gheață pe"} {day.replace(" ", "\u00a0")}
          </h2>
          <p className="xm-final-script">{ended ? "mulțumim că ai fost cu noi" : "adu-ți și prietenii"}</p>
          {ended ? null : <Countdown startsAt={ev.startsAt} endsAt={ev.endsAt} />}
        </div>

        <footer className="xm-foot">
          <div className="xm-foot-row">
            <span>
              {cap(fmtDay(ev.startsAt))} · start {start}
            </span>
            <span>
              <Venue event={ev} />
            </span>
            <span>
              <a href={`mailto:${COMPANY.email}`}>{COMPANY.email}</a> ·{" "}
              <a href={COMPANY.phoneHref}>{COMPANY.phone}</a>
            </span>
          </div>
          <div className="xm-foot-legal">
            <p>
              Organizator: {COMPANY.name} · CUI {COMPANY.cui} · Nr. Reg. Com. {COMPANY.regCom} · {COMPANY.address}
            </p>
            <p>
              <Link href="/terms#bilete">Termeni și condiții</Link>
              <Link href="/privacy">Confidențialitate</Link>
              <a href="https://anpc.ro/ce-este-sal/" target="_blank" rel="noopener noreferrer">ANPC · SAL</a>
              <span>Biletele nu se returnează</span>
            </p>
          </div>
        </footer>
      </section>
    </main>
  );
}
