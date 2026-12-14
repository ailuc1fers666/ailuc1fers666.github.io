<!DOCTYPE html>
<html lang="lv">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>Pārbaudes lapa 😈</title>
<style>
  :root { --bg:#0b0b10; --card:#15151d; --acc:#e11d48; --txt:#e8e8ee; --mut:#8b8b9b; --ok:#22c55e; }
  * { box-sizing:border-box; }
  body { margin:0; min-height:100vh; background:radial-gradient(1200px 600px at 50% -10%, #2a0a14 0%, var(--bg) 60%); color:var(--txt);
         font:16px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif; display:flex; flex-direction:column; align-items:center; padding:2rem 1rem; }
  h1 { font-size:clamp(2rem,6vw,3.5rem); margin:.5rem 0 0; letter-spacing:.02em; }
  h1 span { color:var(--acc); }
  .sub { color:var(--mut); margin:.25rem 0 2rem; text-align:center; }
  .grid { display:grid; gap:1rem; width:100%; max-width:900px; grid-template-columns:repeat(auto-fit,minmax(260px,1fr)); }
  .card { background:var(--card); border:1px solid #23232f; border-radius:14px; padding:1.1rem 1.2rem; }
  .card h2 { margin:0 0 .6rem; font-size:.8rem; text-transform:uppercase; letter-spacing:.12em; color:var(--mut); }
  .big { font-size:2.2rem; font-weight:700; font-variant-numeric:tabular-nums; }
  .ok { color:var(--ok); font-weight:600; }
  dl { margin:0; display:grid; grid-template-columns:auto 1fr; gap:.3rem .9rem; font-size:.92rem; }
  dt { color:var(--mut); } dd { margin:0; word-break:break-word; }
  button { background:var(--acc); color:#fff; border:0; border-radius:10px; padding:.6rem 1.1rem; font:inherit; cursor:pointer; margin-top:.7rem; }
  button:hover { filter:brightness(1.15); }
  footer { margin-top:2.5rem; color:var(--mut); font-size:.85rem; text-align:center; }
</style>
</head>
<body>
  <h1>Pārbaudes <span>lapa</span> 😈</h1>
  <p class="sub">Ja tu šo redzi, tunelis, serveris un pārlūks darbojas. Pagaidām nekā cita te nav, un tas ir normāli.</p>

  <div class="grid">
    <section class="card">
      <h2>Statuss</h2>
      <div class="ok">● Lapa ielādēta</div>
      <div id="http" style="margin-top:.4rem;color:var(--mut)">Pārbaudu savienojumu…</div>
      <button id="ping">Pārbaudīt vēlreiz</button>
    </section>

    <section class="card">
      <h2>Tavs laiks</h2>
      <div class="big" id="clock">--:--:--</div>
      <div id="date" style="color:var(--mut)"></div>
    </section>

    <section class="card">
      <h2>Tavs pārlūks</h2>
      <dl>
        <dt>Valoda</dt><dd id="lang"></dd>
        <dt>Zona</dt><dd id="tz"></dd>
        <dt>Ekrāns</dt><dd id="scr"></dd>
        <dt>Drošs savien.</dt><dd id="https"></dd>
        <dt>Tīkls</dt><dd id="net"></dd>
      </dl>
    </section>
  </div>

  <footer>Luc1fer$ · izveidots 2026-12-14 · visa informācija augšā tiek nolasīta tikai tavā pārlūkā</footer>

<script>
  const $ = id => document.getElementById(id);
  function tick(){
    const d = new Date();
    $("clock").textContent = d.toLocaleTimeString("lv-LV");
    $("date").textContent = d.toLocaleDateString("lv-LV",{weekday:"long",year:"numeric",month:"long",day:"numeric"});
  }
  tick(); setInterval(tick,1000);
  $("lang").textContent = navigator.language;
  $("tz").textContent = Intl.DateTimeFormat().resolvedOptions().timeZone;
  $("scr").textContent = screen.width + "×" + screen.height;
  $("https").textContent = location.protocol === "https:" ? "Jā (HTTPS)" : "Nē (HTTP)";
  $("net").textContent = navigator.onLine ? "Tiešsaistē" : "Bezsaistē";
  async function check(){
    const t0 = performance.now();
    try {
      const r = await fetch("ping.txt?"+Date.now(), {cache:"no-store"});
      const ms = Math.round(performance.now()-t0);
      $("http").textContent = r.ok ? ("Serveris atbild: " + r.status + ", " + ms + " ms") : ("Kļūda: " + r.status);
    } catch(e){ $("http").textContent = "Serveris neatbild"; }
  }
  $("ping").onclick = check; check();
</script>
</body>
</html>
