# Bilete: Petrecere de Crăciun la patinoar (mueve.ro), din 14-12-2026

| Faza | Stare | Verificat | OK Alexandru |
|---|---|---|---|
| 1 FE | aprobat | 1a: 20 incarcari, 67 click-uri, 17 gasiri reparate, /jury 5.6 (estimare ~6.7). 1b: 7 rute noi, 31 incarcari pe 1440 si 390, 35 click-uri, 0 erori, 0 cereri 4xx/5xx, 0 iesiri din ecran, 3 gasiri reparate | 1a: da 14-12; 1b: da 14-12 („baga tot”) |
| 2 DB | aprobat | migrarea 0015 ruleaza de la zero (16 migrari, 23 tabele) si de 2 ori pe aceeasi baza fara eroare; 5 constrangeri (token, cod, sesiune+seq unice, seq intre 1 si N, pret pozitiv); 4 lipsuri vechi din migrari reparate (app_settings, raffle_entries, oblio_invoices, 2 coloane users) | da 14-12 („baga tot”) |
| 3 BE | aprobat | 10 teste node:test pe baza de proba, toate verzi: wave-uri la 0/49/50/119/120/5000 bilete, emitere idempotenta cu 4 apeluri deodata, 10 scanari deodata = 1 intrare, cod scris de mana, pret luat de pe server (pret trimis din browser ignorat), vanzare inchisa, fara Stripe; drepturi: scanare si stare = 403 fara admin, 415 cu text/plain | da 14-12 („baga tot”) |
| 4 Legare | aprobat | 21 incarcari pe 1440 si 390 legate la baza locala, 17 click-uri, 0 erori, 0 cereri 4xx/5xx, 0 iesiri din ecran; poarta: intra / deja folosit / necunoscut (si biletele demo = necunoscut); admin inchide si redeschide vanzarea; numele cu HTML afisat ca text; 1 gasire reparata (text gresit la vanzare inchisa) | da 14-12 („baga live”) |

Pagina: mueve.ro (/) arată petrecerea pentru toată lumea; /petrecere-de-craciun și /craciun trimit acolo. După petrecere: PARTY = false în src/app/page.tsx.
Prețuri: wave-ul se schimbă singur după biletele emise: 50 la 40 lei, 70 la 50 lei, restul la 60 lei (src/server/craciun-event.ts).
După plată: /petrecere-de-craciun/bilete?s=<sesiunea Stripe> arată biletele; webhook-ul și pagina emit biletele, idempotent.
Poarta: /petrecere-de-craciun/poarta, doar conturi admin. Admin: /admin/bilete.
Mail: pleacă doar dacă EMAIL_SERVER și EMAIL_FROM sunt setate (pe prod sunt goale la 14-12).
Sărite la cererea lui Alexandru („hai mai repede”, „baga live”): agenții porții de revizie (reguli, piață, ui, pentest) și /security-review. Verificările de securitate de mai sus le-am făcut eu.
Locul: Patinoar VIVO, Constanța (14-12). Giveaway: buton în /admin/bilete, extrage la întâmplare un bilet scanat la poartă, fără repetări (migrarea 0016, test cu 5 apăsări deodată). Ora rămâne „În timpul serii”.
15-12 (cerere Catalin, cu OK-ul lui Alexandru): prețurile și locurile wave-urilor se setează din /admin/bilete (card „Prețuri și locuri”, app_settings event-waves:<slug>; fără setare = planul de mai sus), „mai sunt X” mereu / niciodată / doar sub un prag. Plata refuză prețul văzut înainte de o schimbare și mai multe bilete decât mai sunt în wave. Un contor fals de bilete vândute NU s-a făcut (practică înșelătoare). Verificat: 16 teste (6 noi, inclusiv prețul mutat în Stripe pe același produs), admin local pe 390 și 1440 (4 cazuri greșite, salvare, pagina publică după salvare), live 07147ff: pagina neschimbată, plata dă link Stripe, preț vechi = 409, ruta admin fără cont = 403. Sărite: /security-review și agenții porții.
