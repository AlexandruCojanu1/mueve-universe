/**
 * Ecran de mentenanță pe landing: doar „ÎN LUCRU” mare pe mijloc.
 * Randat server-side din page.tsx cât timp MAINTENANCE e true, deci
 * site-ul de marketing nu ajunge deloc în browser.
 */
export default function InLucru() {
  return (
    <main className="in-lucru">
      <h1 className="in-lucru-text">ÎN LUCRU</h1>
    </main>
  );
}
