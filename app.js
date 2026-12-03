/* Panou Safe Ads: aplicatia de pe telefon (23.11.2026).
   Totul vine de la serverul de pe Mac, prin tunel; aici nu exista date, chei sau adrese scrise in cod.
   Adresa serverului si cheia dispozitivului se primesc o singura data, din linkul de imperechere. */
'use strict';

const CHEIE_CFG = 'panou.cfg.v1';
const CHEIE_VAZUT = 'panou.vazut.v1';
const API_PERMIS = /^(https:\/\/[a-z0-9-]+\.ngrok-free\.(app|dev)|https:\/\/[a-z0-9-]+\.ngrok\.(app|dev)|http:\/\/127\.0\.0\.1:8095)$/;

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let cfg = null;
try { cfg = JSON.parse(localStorage.getItem(CHEIE_CFG) || 'null'); } catch (e) { cfg = null; }
let vazut = {};
try { vazut = JSON.parse(localStorage.getItem(CHEIE_VAZUT) || '{}') || {}; } catch (e) { vazut = {}; }

const S = { stare: null, stareLa: 0, fire: null, fireLa: 0, clienti: {}, mesaje: null, mesajeLa: 0, cauta: '' };
let temporizator = null;
let randareId = 0;

class EroareAuth extends Error {}
class EroareRetea extends Error {}   // 03.12: Mac-ul nu răspunde; deciziile rămân salvate și se retrimit

/* ------------------------------------------------------------ retea */
async function api(cale, opt = {}) {
  if (!cfg) throw new EroareAuth('neimperecheat');
  let r;
  try {
    r = await fetch(cfg.api + cale, {
      method: opt.method || 'GET',
      headers: Object.assign({ Authorization: 'Bearer ' + cfg.cheie, 'ngrok-skip-browser-warning': '1' },
        opt.body ? { 'Content-Type': 'application/json' } : {}),
      body: opt.body ? JSON.stringify(opt.body) : undefined,
      keepalive: !!opt.keepalive,   // cererea pleacă și dacă aplicația se închide chiar atunci
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
    });
  } catch (e) {
    throw new EroareRetea('Nu ajung la Mac. Verifică internetul; dacă merge, Mac-ul sau tunelul e oprit.');
  }
  if (r.status === 401) throw new EroareAuth('neautorizat');
  const t = await r.text();
  let j = null;
  try { j = JSON.parse(t); } catch (e) { j = null; }
  if (!j) {
    if (/ngrok/i.test(t)) throw new EroareRetea('Tunelul spre Mac nu răspunde (Mac-ul e oprit sau tunelul a căzut).');
    throw new Error('Răspuns neașteptat de la Mac (' + r.status + ').');
  }
  if (!r.ok) throw new Error(j.eroare || ('Eroare ' + r.status));
  return j;
}

/* ------------------------------------------------------------ formatare */
const nf = new Intl.NumberFormat('ro-RO', { maximumFractionDigits: 2 });
function num(x) { return (x === null || x === undefined || x === '') ? '—' : (typeof x === 'number' ? nf.format(x) : esc(x)); }
function unitate(u) { return u ? esc(String(u).replace(/^RON\/zi$/i, 'lei/zi').replace(/^RON$/i, 'lei')) : ''; }
function ora(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  if (isNaN(d)) return esc(ts);
  const azi = new Date();
  const ieri = new Date(Date.now() - 86400000);
  const hm = d.toLocaleTimeString('ro-RO', { hour: '2-digit', minute: '2-digit' });
  if (d.toDateString() === azi.toDateString()) return 'azi, ' + hm;
  if (d.toDateString() === ieri.toDateString()) return 'ieri, ' + hm;
  return d.toLocaleDateString('ro-RO', { day: '2-digit', month: '2-digit' }) + ', ' + hm;
}
function ziua(ts) {
  const d = new Date(ts);
  if (isNaN(d)) return '';
  const azi = new Date();
  if (d.toDateString() === azi.toDateString()) return 'Azi';
  if (d.toDateString() === new Date(Date.now() - 86400000).toDateString()) return 'Ieri';
  return d.toLocaleDateString('ro-RO', { weekday: 'long', day: 'numeric', month: 'long' });
}
function verdictClasa(v) {
  const s = String(v || '').toUpperCase();
  if (s.startsWith('TRECE')) return 'bine';
  if (s.startsWith('RESPING')) return 'rau';
  if (s) return 'atentie';
  return '';
}
function stareClasa(s) { return s === 'ROSU' ? 'rau' : s === 'GALBEN' ? 'atentie' : s === 'VERDE' ? 'bine' : ''; }
function stareText(s) { return s === 'ROSU' ? 'roșu' : s === 'GALBEN' ? 'galben' : s === 'VERDE' ? 'verde' : (s || ''); }
function platforma(p) { return p === 'meta' ? 'Meta' : p === 'google' ? 'Google' : p === 'tiktok' ? 'TikTok' : esc(p || ''); }
const TIPURI = { buget: 'buget', tcpa: 'tCPA', troas: 'tROAS', negative: 'negative', pauza_campanie: 'pauză campanie', activare_campanie: 'pornire campanie', pauza_adset: 'pauză ad set', activare_adset: 'pornire ad set', pauza_ad: 'pauză reclamă', activare_ad: 'pornire reclamă', duplicare_ad: 'copiere reclamă', nota: 'notă' };
function tip(t) { return esc(TIPURI[t] || String(t || '').replace(/_/g, ' ')); }

/* ------------------------------------------------------------ ui comun */
function toast(text, rau) {
  const el = $('#toast');
  el.textContent = text;
  el.className = 'toast' + (rau ? ' rau' : '');
  el.hidden = false;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => { el.hidden = true; }, rau ? 6000 : 3500);
}
function strat(html, la_montare) {
  const s = $('#strat');
  s.innerHTML = '<div class="foaie-jos" role="dialog" aria-modal="true">' + html + '</div>';
  s.hidden = false;
  s.onclick = (e) => { if (e.target === s) inchideStrat(); };
  if (la_montare) la_montare(s);
}
function inchideStrat() { const s = $('#strat'); s.hidden = true; s.innerHTML = ''; }
function seteazaTitlu(t) { $('#titlu').textContent = t; document.title = t === 'Panou' ? 'Panou Safe Ads' : t + ' · Panou'; }
function seteazaActualizat(ts) { $('#actualizat').textContent = ts ? ('actualizat ' + new Date(ts).toLocaleTimeString('ro-RO', { hour: '2-digit', minute: '2-digit' })) : ''; }
function seIncarca(da) { $('#reimprospateaza').classList.toggle('roteste', !!da); }
function main() { return $('#main'); }
function copiaza(text) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    return navigator.clipboard.writeText(text).then(() => toast('Copiat.'), () => copiazaVechi(text));
  }
  copiazaVechi(text);
  return Promise.resolve();
}
function copiazaVechi(text) {
  const t = document.createElement('textarea');
  t.value = text; document.body.appendChild(t); t.select();
  try { document.execCommand('copy'); toast('Copiat.'); } catch (e) { toast('Nu am putut copia.', true); }
  t.remove();
}
function deschideWhatsApp(text) {
  // doar aplicatia WhatsApp (schema whatsapp://), niciodata o pagina web
  window.location.href = 'whatsapp://send?text=' + encodeURIComponent(text);
}
function ciornaPentruClaude(text, slug) {
  if (slug) {
    sessionStorage.setItem('panou.ciorna.c.' + slug, text);
    location.hash = '#/client/' + encodeURIComponent(slug) + '/claude';
    return;
  }
  sessionStorage.setItem('panou.ciorna', text);
  location.hash = '#/claude';
}

/* ------------------------------------------------------------ date */
async function incarcaStare(fortat) {
  if (!fortat && S.stare && Date.now() - S.stareLa < 20000) return S.stare;
  try {
    S.stare = await api('/api/stare');
    S.stareLa = Date.now();
    S.offline = null;
    try { localStorage.setItem('panou.stare.copie', JSON.stringify({ la: Date.now(), stare: S.stare })); } catch (e) { /* plin */ }
  } catch (e) {
    if (e instanceof EroareAuth) throw e;
    let copie = null;
    try { copie = JSON.parse(localStorage.getItem('panou.stare.copie') || 'null'); } catch (x) { copie = null; }
    if (!copie || !copie.stare) throw e;
    S.stare = copie.stare;
    S.stareLa = Date.now();
    S.offline = copie.la;
  }
  actualizeazaInsigne();
  return S.stare;
}
function bandaOffline() {
  return S.offline ? '<div class="avert">Mac-ul nu răspunde acum. Vezi cifrele de la ' + new Date(S.offline).toLocaleTimeString('ro-RO', { hour: '2-digit', minute: '2-digit' }) + '; butoanele de aprobare și Claude merg doar când revine.</div>' : '';
}
async function incarcaFire(fortat) {
  if (!fortat && S.fire && Date.now() - S.fireLa < 4000) return S.fire;
  S.fire = (await api('/api/fire')).fire || [];
  S.fireLa = Date.now();
  actualizeazaInsigne();
  return S.fire;
}
function mesajeVazuteLa() { try { return localStorage.getItem('panou.mesaje.vazut') || ''; } catch (e) { return ''; } }
function actualizeazaInsigne() {
  const a = $('#ins-azi');
  const n = S.stare ? coadaDecizii(S.stare).length : 0;   // 03.12: tot ce așteaptă de la Andrei, nu doar aprobările
  a.textContent = n ? String(n) : '';
  const im = $('#ins-mesaje');
  if (im && S.mesaje) {
    const v = mesajeVazuteLa();
    const noi = S.mesaje.filter((m) => m.ts && m.ts > v).length;
    im.textContent = v && noi ? String(noi) : '';
  }
  const c = $('#ins-claude');
  c.className = 'insigna';
  c.textContent = '';
  if (S.fire) {
    const lucreaza = S.fire.filter((f) => f.stare === 'lucreaza').length;
    const necitite = S.fire.filter((f) => f.ultim_de === 'claude' && (!vazut[f.id] || vazut[f.id] < f.actualizat)).length;
    if (necitite) c.textContent = String(necitite);
    else if (lucreaza) { c.classList.add('punct'); c.textContent = ' '; }
  }
}


/* ------------------------------------------------------------ REZUMATUL ZILEI (și citit, pentru mașină) */
function totaluriIeri(s) {
  let vanzari = 0, cost = 0, leaduri = 0, cuVanzari = 0;
  (s.clienti || []).forEach((c) => {
    const k = c.kpi;
    if (!k || !k.ieri) return;
    cost += k.ieri.cost || 0;
    if (k.lead) leaduri += k.ieri.kpi || 0; else { vanzari += k.ieri.kpi || 0; cuVanzari += 1; }
  });
  return { vanzari, cost, leaduri, cuVanzari };
}
function cardRezumatZi(s) {
  const t = totaluriIeri(s);
  const rosii = (s.clienti || []).filter((c) => c.stare === 'ROSU');
  const urg = (s.clienti || []).reduce((a, c) => a + (c.urgente || 0), 0);
  return '<section class="card rezumat-card"><div class="rand"><h2>Ziua de azi</h2><button class="buton mic-b" id="asculta-rezumat">▶ Ascultă</button></div>' +
    '<div class="rezumat-linii"><div><b>' + n0(t.vanzari) + ' lei</b><span>vânzări reale ieri, ' + t.cuVanzari + ' magazine</span></div>' +
    '<div><b>' + n0(t.leaduri) + '</b><span>leaduri ieri</span></div><div><b>' + n0(t.cost) + ' lei</b><span>cost reclame ieri</span></div>' +
    '<div><b>' + (s.de_aprobat || []).length + '</b><span>așteaptă DA-ul tău</span></div></div>' +
    (rosii.length ? '<p class="mic">Pe roșu: ' + rosii.map((c) => esc(c.nume)).join(', ') + (urg ? ' · ' + urg + ' urgențe în total' : '') + '</p>' : '') + '</section>';
}
function textRezumatZi(s) {
  const t = totaluriIeri(s);
  const rosii = (s.clienti || []).filter((c) => c.stare === 'ROSU').map((c) => c.nume);
  const ap = s.de_aprobat || [];
  const parti = [];
  parti.push('Bună. Ieri, magazinele au făcut ' + n0(t.vanzari) + ' de lei vânzări reale, iar clienții cu leaduri au primit ' + n0(t.leaduri) + ' de leaduri, la ' + n0(t.cost) + ' de lei cost de reclame.');
  if (rosii.length) parti.push('Pe roșu sunt ' + rosii.length + ' clienți: ' + rosii.join(', ') + '.');
  if (ap.length) {
    parti.push(ap.length + (ap.length === 1 ? ' propunere așteaptă' : ' propuneri așteaptă') + ' DA-ul tău.');
    ap.slice(0, 4).forEach((p) => {
      const v = p.verificator ? (String(p.verificator.verdict || '').toUpperCase().startsWith('TRECE') ? ', verificatorul zice că trece' : ', verificatorul are rezerve') : '';
      parti.push(p.client_nume + ': ' + (p.scurt || p.nume || '') + v + '.');
    });
  }
  const azi = (s.de_facut || []).filter((d) => /andrei/i.test(d.cine || '') && /azi/i.test(d.urgenta || ''));
  if (azi.length) parti.push('Ai ' + azi.length + ' lucruri de făcut azi. Primul: ' + azi[0].client_nume + ', ' + azi[0].ce + '.');
  return parti.join(' ');
}
/* ------------------------------------------------------------ router */
function ruta() {
  const h = location.hash.replace(/^#\/?/, '');
  const parti = h.split('/');
  return { v: parti[0] || 'azi', arg: decodeURIComponent(parti.slice(1).join('/') || '') };
}
function marcheazaTab(v) {
  const tab = ({ client: 'clienti', fir: 'claude', ziua: 'azi', decide: 'azi', mesaje: 'azi' })[v] || v;
  $$('#tabbar a').forEach((a) => a.classList.toggle('activ', a.dataset.tab === tab));
}

async function randeaza(fortat) {
  clearTimeout(temporizator);
  const id = ++randareId;
  if (!cfg) return ecranImperechere();
  const { v, arg } = ruta();
  if (v + '/' + arg !== randeaza.ultima) { randeaza.ultima = v + '/' + arg; window.scrollTo(0, 0); }   // 03.12: pagina nouă pornește de sus
  marcheazaTab(v);
  main().classList.toggle('lat', v === 'clienti' || v === 'client');
  document.body.classList.toggle('in-decizii', v === 'decide');
  if (v !== 'decide') D.lista = null;
  seIncarca(true);
  try {
    if (v === 'azi') await vedereAzi(id, fortat);
    else if (v === 'clienti') await vedereClienti(id, fortat);
    else if (v === 'client') await vedereClient(id, arg, fortat);
    else if (v === 'mesaje') await vedereMesaje(id, fortat);
    else if (v === 'claude') await vedereClaude(id, fortat);
    else if (v === 'fir') await vedereFir(id, arg, fortat);
    else if (v === 'ziua') await vedereZiua(id, fortat);
    else if (v === 'decide') await vedereDecide(id, arg);
    else { location.hash = '#/azi'; }
  } catch (e) {
    if (id !== randareId) return;
    if (e instanceof EroareAuth) return ecranNeautorizat();
    main().innerHTML = '<div class="eroare">' + esc(e.message || e) + '</div><div class="butoane"><button class="buton" id="incearca">Încearcă din nou</button></div>';
    $('#incearca').onclick = () => randeaza(true);
  } finally {
    if (id === randareId) seIncarca(false);
  }
}

/* ------------------------------------------------------------ imperechere */
function citestePerechea() {
  const m = location.hash.match(/[#&]p=([A-Za-z0-9_-]+)/);
  if (!m) return null;
  try {
    let b = m[1].replace(/-/g, '+').replace(/_/g, '/');
    while (b.length % 4) b += '=';
    const j = JSON.parse(atob(b));
    if (!j || typeof j.u !== 'string' || typeof j.c !== 'string') return null;
    return { u: j.u.replace(/\/+$/, ''), c: j.c };
  } catch (e) { return null; }
}

async function imperecheaza(p) {
  history.replaceState(null, '', location.pathname + '#/clienti');
  if (!API_PERMIS.test(p.u)) {
    main().innerHTML = '<div class="imperechere"><h2>Link greșit</h2><p class="text-2">Adresa din link nu e una pe care aplicația o acceptă. Cere un link nou de la Claude, de pe Mac.</p></div>';
    return false;
  }
  seteazaTitlu('Împerechere');
  main().innerHTML = '<div class="imperechere"><h2>Leg telefonul de Mac…</h2><p class="text-2">O singură dată.</p></div>';
  try {
    const r = await fetch(p.u + '/api/imperechere', {
      method: 'POST', cache: 'no-store', referrerPolicy: 'no-referrer',
      headers: { 'Content-Type': 'application/json', 'ngrok-skip-browser-warning': '1' },
      body: JSON.stringify({ cod: p.c, nume: (navigator.userAgentData && navigator.userAgentData.platform) || 'telefon' }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.cheie) throw new Error(j.eroare || ('Eroare ' + r.status));
    cfg = { api: p.u, cheie: j.cheie, dispozitiv: j.dispozitiv, din: new Date().toISOString() };
    localStorage.setItem(CHEIE_CFG, JSON.stringify(cfg));
    toast('Gata, telefonul e legat de Mac.');
    return true;
  } catch (e) {
    if (cfg) {
      // browserul e deja legat de Mac (de la o deschidere anterioara a linkului): linkul folosit nu mai conteaza
      toast('Browserul ăsta e deja legat de Mac; linkul nu mai trebuie.');
      return true;
    }
    main().innerHTML = '<div class="imperechere"><h2>Nu s-a putut lega</h2><p class="text-2">' + esc(e.message) + '</p><p class="text-2">Un link se poate folosi o singură dată și e valabil 7 zile. Cere unul nou de la Claude, de pe Mac.</p></div>';
    return false;
  }
}

function ecranImperechere() {
  seteazaTitlu('Panou');
  marcheazaTab('');
  main().innerHTML = '<div class="imperechere"><h2>Aplicația nu e legată încă</h2><p class="text-2">Lipește aici linkul de împerechere primit de la Claude (ține apăsat pe link, Copiază, apoi lipește). Linkul merge o singură dată.</p>' +
    '<textarea id="link-lipit" class="voce-text" placeholder="Lipește linkul aici"></textarea><div class="butoane"><button class="buton principal" id="leaga">Leagă de Mac</button></div></div>';
  $('#leaga').onclick = async () => {
    const m = ($('#link-lipit').value || '').match(/p=([A-Za-z0-9_-]{20,})/);
    if (!m) { toast('Nu găsesc un link de împerechere în textul lipit.', true); return; }
    history.replaceState(null, '', location.pathname + '#p=' + m[1]);
    const p = citestePerechea();
    if (p && await imperecheaza(p)) randeaza(false);
  };
}
function ecranNeautorizat() {
  seteazaTitlu('Panou');
  main().innerHTML = '<div class="imperechere"><h2>Telefonul nu mai e autorizat</h2><p class="text-2">Mac-ul nu mai recunoaște cheia acestui telefon (a fost scoasă sau schimbată). Cere de la Claude un link nou de împerechere.</p><div class="butoane"><button class="buton" id="uita">Șterge legătura veche</button></div></div>';
  $('#uita').onclick = () => { localStorage.removeItem(CHEIE_CFG); cfg = null; ecranImperechere(); };
}

/* ------------------------------------------------------------ AZI */
function cardPropunere(p, compact) {
  const v = p.verificator;
  const vc = v ? verdictClasa(v.verdict) : '';
  const schimbare = (p.de_la !== null && p.de_la !== undefined) || (p.la !== null && p.la !== undefined)
    ? '<div class="valoare">' + num(p.de_la) + '<span class="sageata">→</span>' + num(p.la) + '<span class="unit">' + unitate(p.unitate) + '</span></div>' : '';
  const intreb = (p.de_ce_intreb || []).length ? '<div class="mic">De ce te întreb:</div><ul class="lista">' + p.de_ce_intreb.map((x) => '<li>' + esc(x) + '</li>').join('') + '</ul>' : '';
  const avert = (p.avertismente || []).length ? '<details><summary>Avertismentele gărzii (' + p.avertismente.length + ')</summary><ul class="lista">' + p.avertismente.map((x) => '<li>' + esc(x) + '</li>').join('') + '</ul></details>' : '';
  const motiv = p.motiv ? '<details><summary>Motivul complet</summary><p class="pre text-2">' + esc(p.motiv) + '</p></details>' : '';
  const verif = v ? '<div class="verificator ' + vc + '"><b>Verificatorul: ' + esc(v.verdict) + '</b>' + (v.motiv ? '<details><summary>de ce</summary><p class="pre">' + esc(v.motiv) + '</p></details>' : '') + '</div>' : '';
  const exp = p.expira ? '<span class="mic">expiră ' + ora(p.expira) + '</span>' : '';
  return '<div class="card" data-id="' + esc(p.id) + '">' +
    '<div class="rand"><div class="rand-st"><span class="chip">' + esc(p.client_nume) + '</span><span class="eticheta">' + platforma(p.platforma) + ' · ' + tip(p.tip) + '</span></div><span class="mic">' + esc(p.id) + '</span></div>' +
    (p.nume ? '<div class="titlu-card">' + esc(p.nume) + '</div>' : '') +
    schimbare +
    (p.scurt ? '<div class="text-2">' + esc(p.scurt) + '</div>' : '') +
    (p.text ? '<div class="ciorna">' + esc(p.text) + '</div>' : '') +
    (p.nota ? '<div class="ciorna">' + esc(p.nota) + '</div>' : '') +
    verif + (compact ? '' : intreb + avert + motiv) +
    (exp ? '<div class="rand"><span></span>' + exp + '</div>' : '') +
    '<div class="butoane"><button class="buton pericol" data-act="nu">Nu</button><button class="buton principal" data-act="da">Da, aplică</button></div>' +
    '</div>';
}

function legaButoanePropuneri(radacina, lista) {
  $$('.card[data-id] [data-act]', radacina).forEach((b) => {
    b.onclick = () => {
      const card = b.closest('.card');
      const p = lista.find((x) => x.id === card.dataset.id);
      if (p) confirmaDecizie(p, b.dataset.act === 'da');
    };
  });
}

// 02.12.2026 (Andrei: „sa am in aplicatie o sectiune din asta unde sa aprob sau nu, exact cum am pentru implementari, si
// sa treaca un verificator pe care sa le verifice”): ideile weekly-ului strategic. DA nu aplica nimic: ideea trece la client,
// iar mesajul il trimite Andrei. „Clientul a zis da” porneste un fir cu Claude, care cere „da” in fir inainte de orice schimbare.
const ST_TEXT = { IN_VERIFICARE: 'la verificator', ASTEAPTA_DA: 'așteaptă DA-ul tău', LA_CLIENT: 'la client, aștept răspunsul', CLIENT_DA: 'acceptată, în lucru', CLIENT_NU: 'refuzată de client', MASURATA: 'măsurată', RESPINSA: 'respinsă de tine', EXPIRATA: 'expirată' };

async function shaHex(t) {
  try {
    const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t));
    return Array.from(new Uint8Array(b)).map((v) => v.toString(16).padStart(2, '0')).join('');
  } catch (e) { return ''; }
}
function zileSt(n) { const r = Number(n) % 100; return n + (r === 0 || r >= 20 ? ' de zile' : ' zile'); }
function ziSt(s) { const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? m[3] + '.' + m[2] + '.' + m[1] : String(s || ''); }

function textSt(x) {
  if (x && typeof x === 'object') return (x.ce ? x.ce + ': ' : '') + (x.valoare || x.text || '') + (x.sursa ? ' (' + x.sursa + ')' : '');
  return String(x === null || x === undefined ? '' : x);
}

function listaSt(a) {
  const l = (Array.isArray(a) ? a : (a ? [a] : [])).filter((x) => x !== null && x !== undefined && x !== '');
  return l.length ? '<ul class="lista">' + l.map((x) => '<li>' + esc(textSt(x)) + '</li>').join('') + '</ul>' : '';
}

function detaliiSt(titlu, corp, deschis) {
  return corp ? '<details' + (deschis ? ' open' : '') + '><summary>' + titlu + '</summary>' + corp + '</details>' : '';
}

function cardIdee(x) {
  const v = x.verificator;
  const st = x.status;
  const verif = v ? '<div class="verificator ' + verdictClasa(v.verdict) + '"><b>Verificatorul: ' + esc(v.verdict || 'fără verdict') + '</b>' +
    (v.motiv ? '<p class="pre">' + esc(v.motiv) + '</p>' : '') +
    detaliiSt('Ce cere să corectăm (' + (v.corecturi || []).length + ')', listaSt(v.corecturi)) +
    (v.legal ? '<div class="mic">Legal: ' + esc(v.legal) + '</div>' : '') + '</div>'
    : '<div class="mic">Verificatorul n-a terminat încă.</div>';
  const m = x.masurare || {};
  const rez = m.rezultat;
  let jos = '';
  if (st === 'ASTEAPTA_DA' || st === 'IN_VERIFICARE') {
    jos = '<div class="butoane"><button class="buton pericol" data-st-act="nu">Nu</button><button class="buton principal" data-st-act="da">Da, trimite-o clientului</button></div>';
  } else if (st === 'LA_CLIENT') {
    const t = x.trimis || {};
    if (t.mesaj_id) {
      jos = '<div class="verificator bine">Trimis pe WhatsApp lui ' + esc(x.destinatar || 'client') + ', la ' + esc(ora(t.ts)) + '.</div>';
    } else if (x.fir_trimitere) {
      jos = '<div class="verificator' + (x.trimitere_esuata ? ' rau' : '') + '">' + (x.trimitere_esuata ? 'Netrimis: ' + esc(x.trimitere_esuata.motiv || '') : 'Claude se ocupă de trimitere; dacă nu-l trimite, îți scrie de ce în fir.') + '</div>' +
        '<div class="butoane"><button class="buton mic-b" data-st-fir="' + esc(x.fir_trimitere) + '">Deschide firul</button>' + (x.trimitere_esuata ? '<button class="buton mic-b principal" data-st-act="trimite">Încearcă din nou</button>' : '') + '</div>';
    } else {
      jos = '<div class="mic">Mesajul n-a plecat încă.</div><div class="butoane"><button class="buton mic-b principal" data-st-act="trimite">Trimite prin Claude</button><button class="buton mic-b" data-st-wa="1">Îl trimit eu</button></div>';
    }
    jos += '<div class="mic">După ce îți răspunde clientul:</div><div class="butoane"><button class="buton pericol" data-st-act="client_nu">Clientul a zis nu</button><button class="buton principal" data-st-act="client_da">Clientul a zis da</button></div>';
  } else if (st === 'CLIENT_DA') {
    jos = '<div class="verificator">În lucru' + (m.data ? ' · măsurăm pe ' + esc(ziSt(m.data)) : '') + '</div>' +
      (x.fir ? '<div class="butoane"><button class="buton mic-b" data-st-fir="' + esc(x.fir) + '">Deschide firul cu Claude</button></div>' : '');
  } else if (st === 'MASURATA' && rez) {
    const cl = rez.verdict === 'A_MERS' ? 'bine' : rez.verdict === 'NU_A_MERS' ? 'rau' : 'atentie';
    const cifre = (rez.cifre || []).map((c) => (c && typeof c === 'object') ? { ce: c.ce, valoare: (c.inainte || '?') + ' → ' + (c.dupa || '?'), sursa: c.sursa } : c);
    jos = '<div class="verificator ' + cl + '"><b>Rezultat: ' + esc(rez.verdict_text || rez.verdict) + '</b><p class="pre">' + esc(rez.rezumat || '') + '</p>' + detaliiSt('Cifrele', listaSt(cifre)) + '</div>';
  } else {
    const d = st === 'CLIENT_NU' ? x.raspuns_client : x.decizie;
    jos = '<div class="mic">' + esc(ST_TEXT[st] || st) + (d && d.motiv ? ': ' + esc(d.motiv) : '') + '</div>';
  }
  const noi = listaSt(x.ce_facem_noi);
  const client = listaSt(x.ce_face_clientul);
  const masor = (x.cum_masuram ? '<p class="pre text-2">' + esc(x.cum_masuram) + '</p>' : '') + (x.calcul ? '<p class="pre text-2">' + esc(x.calcul) + '</p>' : '') +
    listaSt(x.riscuri) + (x.cadru ? '<div class="mic">Cadrul: ' + esc(x.cadru) + '</div>' : '');
  return '<div class="card" data-st="' + esc(x.id) + '">' +
    '<div class="rand"><div class="rand-st"><span class="chip">' + esc(x.client_nume || x.client) + '</span><span class="eticheta">idee strategică · ' + esc(ST_TEXT[st] || st) + '</span></div><span class="mic id-st">' + esc(x.id) + '</span></div>' +
    '<div class="titlu-card">' + esc(x.titlu || '') + '</div>' +
    '<div class="text-2">' + esc(x.idee || '') + '</div>' +
    (x.castig_estimat ? '<div class="mic">Ar aduce, după analist: <b>' + esc(x.castig_estimat) + '</b>' + (x.incredere ? ' · încredere ' + esc(x.incredere) : '') + '</div>' : '') +
    verif +
    detaliiSt('Din ce cifre vine', listaSt(x.cifre)) +
    detaliiSt('Ce facem noi și ce face clientul', (noi ? '<div class="mic">Noi:</div>' + noi : '') + (client ? '<div class="mic">Clientul:</div>' + client : '')) +
    detaliiSt('Cum măsurăm, calculul, riscurile', masor) +
    detaliiSt('Găsite pe drum (' + (x.gasite_pe_drum || []).length + ')', listaSt(x.gasite_pe_drum)) +
    detaliiSt('Mesajul pentru ' + esc(x.destinatar || 'client'), x.mesaj_de_trimis ? '<div class="ciorna">' + esc(x.mesaj_de_trimis) + '</div>' : '', st === 'LA_CLIENT') +
    jos + '</div>';
}

function legaButoaneIdei(rad, lista) {
  const gaseste = (el) => { const c = el.closest('.card[data-st]'); return c ? lista.find((x) => x.id === c.dataset.st) : null; };
  $$('.card[data-st] [data-st-act]', rad).forEach((b) => { b.onclick = () => { const x = gaseste(b); if (x) confirmaIdee(x, b.dataset.stAct); }; });
  $$('.card[data-st] [data-st-copiaza]', rad).forEach((b) => { b.onclick = () => { const x = gaseste(b); if (x) copiaza(x.mesaj_de_trimis || ''); }; });
  $$('.card[data-st] [data-st-wa]', rad).forEach((b) => { b.onclick = () => { const x = gaseste(b); if (x) deschideWhatsApp(x.mesaj_de_trimis || ''); }; });
  $$('.card[data-st] [data-st-fir]', rad).forEach((b) => { b.onclick = () => { location.hash = '#/fir/' + b.dataset.stFir; }; });
}

function confirmaIdee(x, act) {
  const v = x.verificator;
  const cuMotiv = act === 'nu' || act === 'client_nu';
  const T = {
    da: ['Trimiți ideea clientului?', 'Claude citește conversația cu ' + esc(x.destinatar || 'clientul') + ' și trimite pe WhatsApp, de pe numărul tău, exact mesajul de mai jos. Dacă vede ceva nepotrivit, nu-l trimite și îți scrie de ce, în fir. În conturi și pe site nu se schimbă nimic.', 'Da, trimite', 'principal'],
    trimite: ['Trimite Claude mesajul?', 'Claude citește conversația cu ' + esc(x.destinatar || 'clientul') + ' și trimite pe WhatsApp, de pe numărul tău, exact mesajul de mai jos.', 'Da, trimite', 'principal'],
    nu: ['Respingi ideea?', 'N-o mai propunem, nici una asemănătoare. Dacă scrii motivul, analistul îl citește data viitoare.', 'Nu, respinge', 'pericol'],
    client_da: ['Clientul a zis da?', 'Pornesc un fir cu Claude, care pregătește partea noastră și îți cere „da” acolo înainte să schimbe ceva pe site sau în conturi. Măsurarea se face singură, peste ' + zileSt(x.masurare_dupa_zile || 30) + '.', 'Da, pornește', 'principal'],
    client_nu: ['Clientul a zis nu?', 'Ideea se închide și n-o mai propunem. Scrie motivul clientului, dacă îl știi.', 'Notează', 'pericol'],
  }[act];
  if (!T) return;
  const avertV = act === 'da' && v && verdictClasa(v.verdict) !== 'bine'
    ? '<div class="eroare">Verificatorul a spus <b>' + esc(v.verdict || 'nimic') + '</b>' + (v.motiv ? ': ' + esc(v.motiv.slice(0, 300)) + (v.motiv.length > 300 ? '…' : '') : '') + '</div>' : '';
  strat('<h2>' + T[0] + '</h2><p>' + esc(x.client_nume || x.client) + ' · ' + esc(x.titlu || '') + ' (' + esc(x.id) + ')</p>' + avertV +
    '<p class="mic">' + T[1] + '</p>' +
    ((act === 'da' || act === 'trimite') && x.mesaj_de_trimis ? '<div class="ciorna">' + esc(x.mesaj_de_trimis) + '</div>' : '') +
    (cuMotiv ? '<div class="compunere"><textarea id="motiv-st" rows="3" maxlength="800" placeholder="De ce? (opțional)"></textarea></div>' : '') +
    '<div class="butoane"><button class="buton" id="renunt">Renunț</button><button class="buton ' + T[3] + '" id="confirm">' + T[2] + '</button></div>',
  () => {
    $('#renunt').onclick = inchideStrat;
    $('#confirm').onclick = async () => {
      const motiv = cuMotiv && $('#motiv-st') ? $('#motiv-st').value.trim() : '';
      $('#confirm').disabled = true; $('#renunt').disabled = true; $('#confirm').textContent = 'Trimit…';
      try {
        const mesaj_sha = (act === 'da' || act === 'trimite') ? await shaHex((x.mesaj_de_trimis || '').trim()) : '';
        const r = await api('/api/strategie', { method: 'POST', body: { id: x.id, act, motiv, mesaj_sha } });
        inchideStrat();
        if (r.ok === false) { toast('Nu s-a putut: ' + (r.eroare || ''), true); return; }
        S.stareLa = 0;
        if (S.clienti && x.client && S.clienti[x.client]) S.clienti[x.client]._la = 0;
        if ((act === 'da' || act === 'trimite') && r.fir) { toast('Claude trimite mesajul.'); location.hash = '#/fir/' + r.fir; return; }
        if ((act === 'da' || act === 'trimite') && r.eroare_fir) { toast('Claude n-a pornit: ' + r.eroare_fir + '. Mesajul e la „Mesaje gata de trimis”.', true); randeaza(true); return; }
        if (act === 'client_da' && r.fir) { toast('Am pornit firul cu Claude.'); location.hash = '#/fir/' + r.fir; return; }
        if (act === 'client_da' && r.eroare_fir) toast('Notat, dar firul n-a pornit: ' + r.eroare_fir, true);
        else toast({ da: x.id + ': mesajul e la „Mesaje gata de trimis”.', nu: x.id + ' respinsă.', client_nu: x.id + ' închisă.' }[act] || 'Notat.');
        randeaza(true);
      } catch (e) {
        inchideStrat();
        if (e instanceof EroareAuth) return ecranNeautorizat();
        toast(e.message, true);
      }
    };
  });
}

function sectiuneStrategie(c) {
  const l = c.strategie || [];
  return '<div class="sectiune"><h2>Ideile strategice</h2><span class="mic">' + l.length + '</span></div>' +
    (l.length ? l.map(cardIdee).join('') : '<div class="gol">Nicio idee încă. Clientul intră în weekly-ul strategic când îi vine rândul: lunea, câte 4 clienți.</div>');
}

function descriereSchimbare(p) {
  const s = [];
  s.push(esc(p.client_nume) + ' · ' + platforma(p.platforma) + ' · ' + tip(p.tip));
  if (p.nume) s.push('<b>' + esc(p.nume) + '</b>');
  if (p.de_la !== null && p.de_la !== undefined) s.push(num(p.de_la) + ' → ' + num(p.la) + ' ' + unitate(p.unitate));
  return s.join('<br>');
}

function confirmaDecizie(p, da) {
  const v = p.verificator;
  const avertV = da && v && verdictClasa(v.verdict) !== 'bine'
    ? '<div class="eroare">Verificatorul a spus <b>' + esc(v.verdict) + '</b>' + (v.motiv ? ': ' + esc(v.motiv.slice(0, 400)) + (v.motiv.length > 400 ? '…' : '') : '') + '</div>' : '';
  strat('<h2>' + (da ? 'Aplic acum în cont?' : 'Respingi propunerea?') + '</h2>' +
    '<p>' + descriereSchimbare(p) + '</p>' + avertV +
    '<p class="mic">' + (da ? 'Garda pilotului verifică din nou valoarea live înainte de scriere și o recitește după.' : 'Propunerea se închide ca RESPINSĂ și nu se mai face.') + ' (' + esc(p.id) + ')</p>' +
    '<div class="butoane"><button class="buton" id="renunt">Renunț</button><button class="buton ' + (da ? 'principal' : 'pericol') + '" id="confirm">' + (da ? 'Da, confirm' : 'Nu, respinge') + '</button></div>',
  () => {
    $('#renunt').onclick = inchideStrat;
    $('#confirm').onclick = async () => {
      $('#confirm').disabled = true; $('#renunt').disabled = true;
      $('#confirm').textContent = da ? 'Aplic…' : 'Respingi…';
      try {
        const r = await api('/api/decizie', { method: 'POST', body: { id: p.id, raspuns: da ? 'da' : 'nu' } });
        inchideStrat();
        arataRezultatDecizie(p, da, r);
        S.stareLa = 0;
        randeaza(true);
      } catch (e) {
        inchideStrat();
        if (e instanceof EroareAuth) return ecranNeautorizat();
        toast(e.message, true);
      }
    };
  });
}

function arataRezultatDecizie(p, da, r) {
  if (!da) {
    toast(r.ok === false ? ('Nu s-a putut: ' + (r.eroare || '')) : (p.id + ' respinsă.'), r.ok === false);
    return;
  }
  const st = r.status || (r.ok === false ? 'EROARE' : '');
  const ok = st === 'APLICAT';
  const det = (r.de_la !== undefined && r.la !== undefined && r.de_la !== null) ? (num(r.de_la) + ' → ' + num(r.la) + ' ' + unitate(r.unitate)) : '';
  const rb = r.readback ? (r.readback.ok ? 'Recitit live: ' + num(r.readback.valoare_citita) : 'Recitirea a picat') : '';
  const bloc = r.decizie && (r.decizie.blocat || []).length ? '<ul class="lista">' + r.decizie.blocat.map((x) => '<li>' + esc(typeof x === 'string' ? x : JSON.stringify(x)) + '</li>').join('') + '</ul>' : '';
  strat('<h2>' + (ok ? 'Aplicat' : 'Nu s-a aplicat') + '</h2>' +
    '<p>' + esc(p.client_nume) + (p.nume ? ' · ' + esc(p.nume) : '') + '<br>' + det + '</p>' +
    (ok ? '<div class="verificator bine">' + esc(rb || 'Scris în cont.') + '</div>' : '<div class="eroare">' + esc(st) + (r.eroare ? ': ' + esc(r.eroare) : '') + bloc + '</div>') +
    '<div class="butoane"><button class="buton principal" id="ok">OK</button></div>',
  () => { $('#ok').onclick = inchideStrat; });
}

// 24.11.2026 (Andrei: „sa am in aplicatie posibilitatea sa dau accept la toate”): toate propunerile care asteapta DA, in afara
// de cele respinse de verificator (acelea doar una cate una). Serverul le aplica pe rand, fiecare cu garda ei, in fundal.
function confirmaAcceptToate(lista, respinse) {
  const rand = (p) => '<li>' + esc(p.id) + ' · ' + esc(p.client_nume) + (p.nume ? ' · ' + esc(p.nume) : '') +
    (p.de_la !== null && p.de_la !== undefined ? ' · ' + num(p.de_la) + ' → ' + num(p.la) + ' ' + unitate(p.unitate) : (p.scurt ? ' · ' + esc(p.scurt) : '')) + '</li>';
  strat('<h2>Accept la toate (' + lista.length + ')?</h2><p class="text-2">Le aplic pe rând, fiecare cu garda ei:</p><ul class="lista">' +
    lista.map(rand).join('') + '</ul>' +
    (respinse.length ? '<p class="text-2">Rămân, pentru că le-a respins verificatorul (le aprobi separat dacă vrei):</p><ul class="lista">' + respinse.map(rand).join('') + '</ul>' : '') +
    '<div class="butoane"><button class="buton" id="renunt">Renunț</button><button class="buton principal" id="confirm">Accept (' + lista.length + ')</button></div>',
  () => {
    $('#renunt').onclick = inchideStrat;
    $('#confirm').onclick = async () => {
      $('#confirm').disabled = true; $('#renunt').disabled = true;
      $('#confirm').textContent = 'Pornesc…';
      let lot;
      try {
        lot = await api('/api/decizie-toate', { method: 'POST', body: { ids: lista.map((p) => p.id), sursa: 'aplicatie' } });
      } catch (e) {
        if (e instanceof EroareAuth) { inchideStrat(); return ecranNeautorizat(); }
        strat('<h2>Nu s-a putut porni</h2><div class="eroare">' + esc(e.message) + '</div><div class="butoane"><button class="buton principal" id="ok">OK</button></div>', () => { $('#ok').onclick = inchideStrat; });
        return;
      }
      if (!lot.ok) {
        strat('<h2>Nimic de aprobat</h2><div class="eroare">' + esc(lot.eroare || '') + '</div><div class="butoane"><button class="buton principal" id="ok">OK</button></div>', () => { $('#ok').onclick = inchideStrat; });
        return;
      }
      let st = null;
      for (let i = 0; i < 200; i++) {   // ~10 minute; garda citeste live fiecare propunere
        await new Promise((r) => setTimeout(r, 3000));
        try { st = await api('/api/decizie-toate?lot=' + encodeURIComponent(lot.lot)); } catch (e) { continue; }
        const facute = Object.keys(st.rezultate || {}).length;
        const b = $('#confirm');
        if (b) b.textContent = 'Aplic ' + facute + ' din ' + lot.pornite.length + '…';
        if (st.gata) break;
      }
      const rez = (st && st.rezultate) || {};
      const linii = lot.pornite.map((id) => {
        const p = lista.find((x) => x.id === id) || { id: id, client_nume: '' };
        const r = rez[id];
        const txt = !r ? 'încă se aplică (vezi peste puțin în listă)' : (r.ok ? (r.status || 'aplicat') : ((r.status || 'eroare') + (r.motiv ? ': ' + r.motiv : (r.eroare ? ': ' + r.eroare : ''))));
        return '<li>' + esc(id) + ' · ' + esc(p.client_nume) + ': <b>' + esc(txt) + '</b></li>';
      }).concat((lot.sarite || []).map((x) => '<li>' + esc(x.id) + ': <b>sărită</b> (' + esc(x.motiv) + ')</li>'));
      strat('<h2>Rezultat</h2><ul class="lista">' + linii.join('') + '</ul><div class="butoane"><button class="buton principal" id="ok">OK</button></div>',
        () => { $('#ok').onclick = inchideStrat; });
      S.stareLa = 0;
      randeaza(true);
    };
  });
}

function grupeaza(lista, cheie) {
  const m = new Map();
  lista.forEach((x) => { const k = x[cheie]; if (!m.has(k)) m.set(k, []); m.get(k).push(x); });
  return m;
}

/* ------------------------------------------------------------ AZI: COADA „DE DECIS” (03.12.2026)
   Andrei, 03.12: „Aplicația are un user experience ... greoi, trec greu prin el, sunt o grămadă de mesaje ... mai ușor să
   aplic anumite chestii”, apoi „Da, construiește”. Azi arată doar ce așteaptă de la el; „Începe” le ia pe rând, câte una pe
   ecran, cu butoanele jos. Un tap decide: acțiunea pleacă după 5 secunde, timp în care „Anulează” o oprește. Informările
   (ce s-a aplicat, treburile lui Claude, ideile, mesajul zilei, sistemul) stau la „Ce s-a făcut azi” (#/ziua). */
const ASTEAPTA_MS = 5000;
const CHEIE_ACTIUNI = 'panou.actiuni.v1';
const RE_URGENT = /\b(azi|astazi|astăzi|diseara|diseară|maine|mâine|00:00)\b/i;
const TIP_ET = { aprobare: 'aprobare', idee: 'idee strategică', intrebare: 'întrebare', mesaj: 'mesaj către client', facut: 'de făcut' };
const TIP_IC = { aprobare: ['✓', 'a'], idee: ['★', 'i'], intrebare: ['?', 'q'], mesaj: ['✉', 'm'], facut: ['!', 'f'] };
const D = { lista: null, i: 0, sursa: null, decise: 0, sarite: 0, raspunsuri: 0, aplicare: null };   // pachetul de decizii deschis
const Rezolvate = new Map();   // cheie -> ms: ascunse până vine o stare care nu le mai are (sau 15 minute)
let inAsteptare = [];          // deciziile din cele 5 secunde de „Anulează”
let inZbor = [];               // plecate, fără răspuns de la Mac încă: rămân salvate și se retrimit la pornire

function txt(x) { return (x === null || x === undefined || x === '') ? '—' : (typeof x === 'number' ? nf.format(x) : String(x)); }
function titluPropunere(p) {
  const u = String(p.unitate || '').replace(/^RON\/zi$/i, 'lei/zi').replace(/^RON$/i, 'lei');
  return (p.nume || TIPURI[p.tip] || p.tip || 'Propunere') + ((p.de_la !== null && p.de_la !== undefined) ? ': ' + txt(p.de_la) + ' → ' + txt(p.la) + (u ? ' ' + u : '') : '');
}
function cate(n, sg, pl) { return n === 1 ? '1 ' + sg : n + ((n % 100 === 0 || n % 100 >= 20) ? ' de ' : ' ') + pl; }
function scurtEt(t) { t = String(t || ''); return t.length > 60 ? t.slice(0, 57) + '…' : t; }

function coadaBruta(s) {
  if (!s) return [];
  const out = [];
  (s.de_aprobat || []).forEach((p) => out.push({ tip: 'aprobare', cheie: 'p:' + p.id, client: p.client, client_nume: p.client_nume, titlu: titluPropunere(p), urgent: true, ord: 0, p }));
  (s.strategie || []).filter((x) => x.status === 'ASTEAPTA_DA').forEach((x) => out.push({ tip: 'idee', cheie: 'i:' + x.id, client: x.client, client_nume: x.client_nume || x.client, titlu: x.titlu || 'Idee strategică', urgent: false, ord: 1, x }));
  (s.intrebari || []).filter((q) => q.cheie).forEach((q) => out.push({ tip: 'intrebare', cheie: 'q:' + q.cheie, client: q.client, client_nume: q.client_nume, titlu: q.intrebare || q.text || '', urgent: RE_URGENT.test(q.text || ''), ord: 2, q }));
  (s.ciorne || []).filter((c) => c.cheie && !c.strategie && !c.decizie).forEach((c) => out.push({ tip: 'mesaj', cheie: 'm:' + c.cheie, client: c.client, client_nume: c.client_nume, titlu: 'Către ' + (c.destinatar || 'client') + (c.ce ? ': ' + c.ce : ''), urgent: /azi/i.test(c.urgenta || ''), ord: 3, c }));
  (s.de_facut || []).filter((d) => d.cheie && /andrei/i.test(d.cine || '') && !d.facut).forEach((d) => out.push({ tip: 'facut', cheie: 'f:' + d.cheie, client: d.client, client_nume: d.client_nume, titlu: d.ce || '', urgent: /azi/i.test(d.urgenta || ''), ord: 4, d }));
  return out;
}
function coadaDecizii(s) {
  const bruta = coadaBruta(s);
  const chei = new Set(bruta.map((x) => x.cheie));
  const t = Date.now();
  Rezolvate.forEach((la, k) => { if (!chei.has(k) || t - la > 15 * 60000) Rezolvate.delete(k); });
  const ascunse = new Set(inAsteptare.map((a) => a.cheie).concat(Array.from(Rezolvate.keys())));
  const rosu = new Set(((s && s.clienti) || []).filter((c) => c.stare === 'ROSU').map((c) => c.slug));
  return bruta.filter((x) => !ascunse.has(x.cheie)).map((x, i) => Object.assign(x, { poz: i })).sort((a, b) =>
    ((a.ord === 0 ? 0 : 1) - (b.ord === 0 ? 0 : 1)) || ((b.urgent ? 1 : 0) - (a.urgent ? 1 : 0)) || (a.ord - b.ord) ||
    ((rosu.has(b.client) ? 1 : 0) - (rosu.has(a.client) ? 1 : 0)) || (a.poz - b.poz));
}
function randCoada(x) {
  const ic = TIP_IC[x.tip] || ['•', 'f'];
  return '<a class="rand-coada" href="#/decide/' + encodeURIComponent(x.cheie) + '"><span class="tip-ic ' + ic[1] + '">' + ic[0] + '</span>' +
    '<span class="t"><span class="sus-t">' + esc(x.client_nume || x.client || '') + ' · ' + TIP_ET[x.tip] + (x.urgent && x.tip !== 'aprobare' ? ' · urgent' : '') + '</span>' +
    '<span class="jos-t">' + esc(x.titlu) + '</span></span><span class="sag">›</span></a>';
}

async function vedereAzi(id, fortat) {
  seteazaTitlu('Azi');
  if (!S.stare) main().innerHTML = '<div class="incarcare">Se încarcă…</div>';
  const s = await incarcaStare(fortat);
  if (id !== randareId) return;
  seteazaActualizat(s.generat);
  const coada = coadaDecizii(s);
  let h = bandaOffline() + '<div id="banda-mac"></div>';
  if (s.kill_switch && s.kill_switch.stare && s.kill_switch.stare !== 'ON') h += '<div class="eroare">Comutatorul pilotului e pe <b>' + esc(s.kill_switch.stare) + '</b>' + (s.kill_switch.motiv ? ': ' + esc(s.kill_switch.motiv) : '') + '</div>';
  (s.erori || []).forEach((e) => { h += '<div class="eroare">' + esc(e) + '</div>'; });
  const t = totaluriIeri(s);
  const rosii = (s.clienti || []).filter((c) => c.stare === 'ROSU').length;
  h += '<a class="banda-ieri" href="#/clienti"><span>Ieri <b>' + n0(t.vanzari) + ' lei</b></span><span><b>' + n0(t.leaduri) + '</b> leaduri</span><span><b' + (rosii ? ' class="rau-t"' : '') + '>' + rosii + '</b> pe roșu ›</span></a>';
  const aprobari = (s.de_aprobat || []).filter((p) => !Rezolvate.has('p:' + p.id) && !inAsteptare.some((a) => a.cheie === 'p:' + p.id));
  const respinse = aprobari.filter((p) => p.verificator && verdictClasa(p.verificator.verdict) === 'rau');
  const deAcceptat = aprobari.filter((p) => !respinse.includes(p));
  if (coada.length) {
    const nr = (tp) => coada.filter((x) => x.tip === tp).length;
    const chips = [['aprobare', 'aprobare', 'aprobări'], ['idee', 'idee strategică', 'idei strategice'], ['intrebare', 'întrebare', 'întrebări'],
      ['mesaj', 'mesaj către clienți', 'mesaje către clienți'], ['facut', 'de făcut', 'de făcut']]
      .filter((c) => nr(c[0])).map((c) => '<span>' + cate(nr(c[0]), c[1], c[2]) + '</span>').join('');
    const min = Math.max(1, Math.round(coada.length / 3));
    h += '<section class="erou"><h2>' + (coada.length === 1 ? 'Te așteaptă un lucru' : 'Te așteaptă ' + cate(coada.length, 'lucru', 'lucruri')) + '</h2>' +
      '<div class="sub">cam ' + cate(min, 'minut', 'minute') + '</div><div class="chips">' + chips + '</div>' +
      '<a class="buton-mare" href="#/decide">Începe →</a>' +
      (deAcceptat.length ? '<button class="buton-secundar" id="accept-toate" type="button">Accept la toate aprobările (' + deAcceptat.length + ')' +
        (respinse.length ? ', fără ' + (respinse.length === 1 ? 'cea respinsă' : 'cele ' + respinse.length + ' respinse') : '') + '</button>' : '') +
      '</section>';
    const MAX = 5;
    const vizibile = S.coadaToata ? coada : coada.slice(0, MAX);
    h += '<nav class="lista-coada" aria-label="Ce te așteaptă">' + vizibile.map(randCoada).join('') +
      (coada.length > vizibile.length ? '<button class="rand-coada mai-mult" id="coada-toata" type="button">încă ' + (coada.length - vizibile.length) + ' ›</button>' : '') + '</nav>';
  } else {
    h += '<section class="erou gol-erou"><h2>Nimic nu te așteaptă</h2><div class="sub">Ai decis tot. Te anunț când apare ceva nou.</div></section>';
  }
  const ap = (s.aplicat_azi || []).length;
  h += '<a class="rand-plat" href="#/ziua"><span>Ce s-a făcut azi' + (ap ? ' · ' + cate(ap, 'schimbare', 'schimbări') : '') + '</span><span class="sag">›</span></a>';
  h += '<a class="rand-plat" href="#/ziua" id="sistem-scurt"><span>Pilot, WhatsApp, Mac</span><span class="mic">verific…</span></a>';
  if (s.zi && s.zi !== new Date().toLocaleDateString('sv-SE')) h += '<p class="mic">Pilotul n-a terminat încă rularea de azi; analizele sunt din ' + esc(ziSt(s.zi)) + '.</p>';
  main().innerHTML = h;
  const bt = $('#accept-toate');
  if (bt) bt.onclick = () => confirmaAcceptToate(deAcceptat, respinse);
  const ct = $('#coada-toata');
  if (ct) ct.onclick = () => { S.coadaToata = true; randeaza(false); };
  incarcaSistem();
  programeaza(() => randeaza(true), 90000);
}

/* „Ce s-a făcut azi”: tot ce era pe vechea pagină Azi și nu cere o decizie */
async function vedereZiua(id, fortat) {
  seteazaTitlu('Ziua de azi');
  if (!S.stare) main().innerHTML = '<div class="incarcare">Se încarcă…</div>';
  const s = await incarcaStare(fortat);
  if (id !== randareId) return;
  seteazaActualizat(s.generat);
  let h = bandaOffline() + '<div id="banda-mac"></div>';
  if (s.zi && s.zi !== new Date().toLocaleDateString('sv-SE')) h += '<div class="avert">Pilotul n-a terminat încă rularea de azi. Analizele sunt din ' + esc(ziSt(s.zi)) + '.</div>';
  const nrCoada = coadaDecizii(s).length;
  h += '<a class="rand-plat" href="#/azi"><span>‹ Ce te așteaptă</span><span class="mic">' + (nrCoada ? cate(nrCoada, 'lucru', 'lucruri') : 'nimic') + '</span></a>';
  h += cardRezumatZi(s);

  const aplicate = s.aplicat_azi || [];
  h += '<div class="sectiune"><h2>Aplicat azi</h2><span class="mic">' + aplicate.length + '</span></div>';
  h += aplicate.length ? '<div class="card"><ul class="lista aplicate">' + aplicate.map((p, i) => '<li><span><b>' + esc(p.client_nume) + '</b> · ' + esc(p.nume || tip(p.tip)) + (p.de_la !== null && p.de_la !== undefined ? ' · ' + num(p.de_la) + ' → ' + num(p.la) + ' ' + unitate(p.unitate) : '') + ' <span class="mic">' + esc(p.id) + ', ' + ora(p.aplicat) + '</span></span><button class="buton mic-b" data-anuleaza="' + i + '">Anulează</button></li>').join('') + '</ul></div>' : '<div class="gol">Nimic aplicat azi.</div>';

  const decise = (s.ciorne || []).filter((c) => c.decizie);
  if (decise.length) {
    h += '<div class="sectiune"><h2>Mesaje către clienți</h2><span class="mic">' + decise.length + '</span></div><div class="card"><ul class="lista aplicate">' +
      decise.map((c, i) => {
        const d = c.decizie || {};
        const tr = d.trimis || {};
        const st = d.decizie === 'nu' ? 'oprit de tine' : tr.mesaj_id ? 'trimis la ' + ora(tr.ts) : d.netrimis ? 'Claude nu l-a trimis: ' + d.netrimis.motiv
          : d.trimitere_esuata ? 'netrimis: ' + (d.trimitere_esuata.motiv || '') : (d.decizie === 'schimba' ? 'Claude îl rescrie; ți-l arată în fir' : 'Claude se ocupă');
        return '<li><span><b>' + esc(c.client_nume) + '</b> · către ' + esc(c.destinatar || 'client') + ' <span class="mic">' + esc(st) + '</span></span><span class="butoane-mici">' +
          (d.trimitere_esuata && !tr.mesaj_id ? '<button class="buton mic-b principal" data-reincearca="' + i + '">Din nou</button>' : '') +
          (d.fir ? '<button class="buton mic-b" data-fir="' + esc(d.fir) + '">Firul</button>' : '') + '</span></li>';
      }).join('') + '</ul></div>';
  }

  const stRest = (s.strategie || []).filter((x) => x.status !== 'ASTEAPTA_DA');
  if (stRest.length) h += '<div class="sectiune"><h2>Strategie</h2><span class="mic">' + stRest.length + '</span></div>' + stRest.map(cardIdee).join('');
  if ((s.amanate || []).length) h += '<details><summary>Amânate de gardă (' + s.amanate.length + '), se pot aproba și ele</summary><div id="amanate">' + s.amanate.map((p) => cardPropunere(p, true)).join('') + '</div></details>';

  const randFacut = (d) => '<li><b>' + esc(d.client_nume) + '</b>' + (d.urgenta ? ' <span class="chip' + (d.urgenta === 'azi' ? ' atentie' : '') + '">' + esc(d.urgenta) + '</span>' : '') + '<div>' + esc(d.ce) + '</div>' + (d.castig ? '<div class="mic">câștig: ' + esc(d.castig) + '</div>' : '') + '</li>';
  const laClaude = (s.de_facut || []).filter((d) => /andrei/i.test(d.cine || '') && d.facut && d.facut_prin === 'claude');
  const bifate = (s.de_facut || []).filter((d) => /andrei/i.test(d.cine || '') && d.facut && d.facut_prin !== 'claude');
  const restul = (s.de_facut || []).filter((d) => !/andrei/i.test(d.cine || ''));
  if (laClaude.length) h += '<div class="sectiune"><h2>Treburi date lui Claude</h2><span class="mic">' + laClaude.length + '</span></div><div class="card"><ul class="lista aplicate">' +
    laClaude.map((d) => '<li><span><b>' + esc(d.client_nume) + '</b> · ' + esc(scurtEt(d.ce)) + '</span>' + (d.facut_fir ? '<button class="buton mic-b" data-fir="' + esc(d.facut_fir) + '">Firul</button>' : '') + '</li>').join('') + '</ul></div>';
  if (bifate.length) h += '<details><summary>Bifate de tine (' + bifate.length + ')</summary><div class="card"><ul class="lista">' + bifate.map(randFacut).join('') + '</ul></div></details>';
  if (restul.length) h += '<details><summary>Ce face Claude (' + restul.length + ')</summary><div class="card"><ul class="lista">' + restul.map(randFacut).join('') + '</ul></div></details>';
  const idei = s.idei || [];
  if (idei.length) h += '<details><summary>Idei (' + idei.length + ')</summary><div class="card"><ul class="lista">' + idei.map((d) => '<li><b>' + esc(d.client_nume) + '</b>: ' + esc(d.idee) + (d.cifra ? '<div class="mic">' + esc(d.cifra) + '</div>' : '') + '</li>').join('') + '</ul></div></details>';
  if (s.mesaj_zi) h += '<details><summary>Mesajul zilei, întreg</summary><div class="card pre mesaj-feed">' + esc(s.mesaj_zi) + '</div></details>';
  h += '<a class="rand-plat spatiu-sus" href="#/mesaje"><span>Ce ți-au trimis automatizările</span><span class="sag">›</span></a>';
  h += '<div class="sectiune"><h2>Sistemul</h2></div><div class="card" id="sistem"><span class="mic">Verific…</span></div>';
  main().innerHTML = h;
  legaButoanePropuneri(main(), s.amanate || []);
  legaButoaneIdei(main(), s.strategie || []);
  $$('[data-anuleaza]').forEach((b) => { b.onclick = () => confirmaAnulare(aplicate[Number(b.dataset.anuleaza)]); });
  $$('[data-fir]').forEach((b) => { b.onclick = () => { location.hash = '#/fir/' + b.dataset.fir; }; });
  $$('[data-reincearca]').forEach((b) => {
    b.onclick = async () => {
      const c = decise[Number(b.dataset.reincearca)];
      const sh = await shaHex((c.mesaj || '').trim());
      programeazaActiune('m:' + c.cheie, { tip: 'mesaj', cheie: c.cheie, act: 'trimite', mesaj_sha: sh }, 'Trimit din nou mesajul către ' + (c.destinatar || 'client'));
    };
  });
  const ar = $('#asculta-rezumat');
  if (ar) ar.onclick = () => asculta(ar, textRezumatZi(s));
  incarcaSistem();
  programeaza(() => randeaza(true), 90000);
}

/* ---------- câte o decizie pe ecran (#/decide, #/decide/<cheie>) ---------- */
async function vedereDecide(id, arg) {
  const s = await incarcaStare(false);
  if (id !== randareId) return;
  if (!D.lista || D.sursa !== (arg || '')) {
    D.lista = coadaDecizii(s);
    D.sursa = arg || '';
    D.i = 0; D.decise = 0; D.sarite = 0; D.raspunsuri = 0; D.aplicare = null;
    if (arg) {
      const k = D.lista.findIndex((x) => x.cheie === arg);
      if (k > 0) D.lista.unshift(D.lista.splice(k, 1)[0]);
    }
  }
  deseneazaDecizia();
}

function deseneazaDecizia() {
  const x = D.lista && D.lista[D.i];
  if (!x) return ecranGata();
  seteazaTitlu((D.i + 1) + ' din ' + D.lista.length);
  const pct = Math.round(100 * D.i / D.lista.length);
  main().innerHTML = '<div class="decide"><div class="progres-d"><div class="bara"><i></i></div><span>' + esc(TIP_ET[x.tip]) + '</span>' +
    '<button class="sari-deck" data-d="sari" type="button">Sari ›</button><button class="inchide-deck" id="inchide-deck" type="button" aria-label="Închide">✕</button></div>' +
    cardDecizie(x) + '</div>';
  $('.progres-d .bara i').style.width = pct + '%';   // CSP: fără atribute style în HTML
  $('#inchide-deck').onclick = () => { location.hash = '#/azi'; };
  const det = $('#detalii-buton');
  if (det) det.onclick = () => { const c = $('#detalii-corp'); c.hidden = !c.hidden; det.textContent = c.hidden ? 'Detalii ▾' : 'Ascunde detaliile ▴'; };
  $$('[data-d]').forEach((b) => { b.onclick = () => actiuneDecizie(x, b.dataset.d); });
  window.scrollTo(0, 0);
}

function ecranGata() {
  seteazaTitlu('Gata');
  main().innerHTML = '<div class="gata"><div class="bifa">✓</div><h2>' + (D.decise ? 'Gata' : 'Nimic de decis') + '</h2>' +
    '<p class="text-2">' + (D.decise ? 'Ai decis ' + (D.decise === 1 ? 'un lucru' : cate(D.decise, 'lucru', 'lucruri')) + '.' : 'Nu te așteaptă nimic acum.') +
    (D.sarite ? ' Ai lăsat ' + (D.sarite === 1 ? 'unul' : D.sarite) + ' pe mai târziu; ' + (D.sarite === 1 ? 'îl găsești' : 'le găsești') + ' pe Azi.' : '') + '</p>' +
    (D.raspunsuri && !D.aplicare ? (D.aplicare = { stare: 'astept' }, '') : '') + blocAplicare() +
    '<a class="buton-mare" href="#/azi">Înapoi la Azi</a></div>';
  if (D.raspunsuri) { D.raspunsuri = 0; aplicaAcumDupaGata(); }
}

/* starea aplicării ține în D, ca „Gata” să o arate și după o redesenare (aplicația revine din fundal) */
function blocAplicare() {
  const a = D.aplicare;
  if (!a) return '';
  let h = '';
  if (a.stare === 'astept') h = '<p class="mic">Când pleacă și ultimele răspunsuri, Claude aplică pe loc ce nu poate aștepta până la noapte…</p>';
  else if (a.stare === 'pornit') h = '<div class="verificator bine">Claude aplică acum ce nu poate aștepta până la noapte (' + cate(a.n, 'răspuns', 'răspunsuri') + '). Restul îl aplică analiștii la 01:00.</div>' +
    '<a class="buton-mare secundar" href="#/fir/' + esc(a.fir) + '">Vezi ce face</a>';
  else if (a.stare === 'gol') h = '<p class="mic">Răspunsurile au plecat deja la Claude.</p>';
  else h = '<div class="avert">' + esc(a.eroare || 'Aplicarea pornește singură, în câteva minute după ultimul răspuns.') + '</div>';
  return '<div id="aplica-acum" class="aplica-acum">' + h + '</div>';
}
function arataAplicarea() { const el = $('#aplica-acum'); if (el) el.outerHTML = blocAplicare(); }

/* 03.12.2026 (Andrei: „n-ar trebui sa primeasca task, sa le faca pe moment”): după ultima decizie, un singur fir Claude
   aplică pe loc ce nu poate aștepta rularea de la 01:00 (programări cu dată sau oră, ținte noi, ce e „azi”).
   Dacă aplicația se închide înainte, serverul pornește singur firul la 3 minute după ultimul răspuns. */
async function aplicaAcumDupaGata() {
  const pana = Date.now() + 25000;   // lasă cele 5 secunde de „Anulează” să treacă și răspunsurile să ajungă la Mac
  while ((inAsteptare.length || inZbor.length) && Date.now() < pana) await new Promise((r) => setTimeout(r, 400));
  try {
    const r = await api('/api/aplica-acum', { method: 'POST', body: {} });
    if (r.gol) D.aplicare = { stare: 'gol' };
    else if (r.ok && r.fir) { D.aplicare = { stare: 'pornit', fir: r.fir, n: r.n }; S.fireLa = 0; }
    else D.aplicare = { stare: 'eroare', eroare: 'Claude n-a pornit acum: ' + (r.eroare || '') + '. Reîncerc singur în câteva minute.' };
  } catch (e) {
    D.aplicare = { stare: 'eroare', eroare: 'Nu ajung la Mac acum. Aplicarea pornește singură, în câteva minute după ultimul răspuns.' };
  }
  arataAplicarea();
}

function titluD(t) { t = String(t || ''); return '<h3' + (t.length > 140 ? ' class="lung"' : '') + '>' + esc(t) + '</h3>'; }
function chipVerdict(v) {
  if (!v || !v.verdict) return '';
  return '<span class="chip ' + verdictClasa(v.verdict) + '">verificator: ' + esc(String(v.verdict).toLowerCase()) + '</span>';
}

function cardDecizie(x) {
  let cap = '<span class="chip">' + esc(x.client_nume || x.client || '') + '</span>';
  let corp = '';
  let detalii = '';
  let butoane = '';
  const bt = (d, cls, text) => '<button type="button" class="' + cls + '" data-d="' + d + '">' + text + '</button>';
  if (x.tip === 'aprobare') {
    const p = x.p;
    const v = p.verificator;
    const vc = v ? verdictClasa(v.verdict) : '';
    cap += chipVerdict(v) + '<span class="chip">' + platforma(p.platforma) + ' · ' + tip(p.tip) + '</span>';
    corp = '<h3>' + esc(p.nume || tip(p.tip)) + '</h3>' +
      ((p.de_la !== null && p.de_la !== undefined) ? '<div class="valoare-mare">' + num(p.de_la) + ' → ' + num(p.la) + '<span class="unit">' + unitate(p.unitate) + '</span></div>' : '') +
      (p.scurt ? '<div class="de-ce">' + esc(p.scurt) + '</div>' : '') +
      (p.text ? '<div class="bula-wa">' + esc(p.text) + '</div>' : '') + (p.nota ? '<div class="bula-wa">' + esc(p.nota) + '</div>' : '') +
      (vc === 'rau' && v.motiv ? '<div class="reco rau"><b>Verificatorul a respins</b>' + esc(v.motiv.slice(0, 400)) + (v.motiv.length > 400 ? '…' : '') + '</div>' : '') +
      (vc === 'atentie' && v.motiv ? '<div class="reco atentie"><b>Verificatorul: atenție</b>' + esc(v.motiv.slice(0, 300)) + (v.motiv.length > 300 ? '…' : '') + '</div>' : '');
    detalii = (p.motiv ? '<p class="pre">' + esc(p.motiv) + '</p>' : '') +
      ((p.de_ce_intreb || []).length ? '<div class="mic">De ce te întreb:</div><ul class="lista">' + p.de_ce_intreb.map((y) => '<li>' + esc(y) + '</li>').join('') + '</ul>' : '') +
      ((p.avertismente || []).length ? '<div class="mic">Avertismentele gărzii:</div><ul class="lista">' + p.avertismente.map((y) => '<li>' + esc(y) + '</li>').join('') + '</ul>' : '') +
      (v && v.motiv && vc === 'bine' ? '<p class="pre">Verificatorul: ' + esc(v.motiv) + '</p>' : '') +
      '<p class="mic">' + esc(p.id) + (p.expira ? ' · expiră ' + ora(p.expira) : '') + ' · garda pilotului recitește valoarea live înainte de scriere.</p>';
    butoane = bt('nu', 'nu', 'Nu') + bt('sari', 'gri', 'Mai târziu') + bt('da', vc === 'rau' ? 'da atentie' : 'da', vc === 'rau' ? 'Da, totuși' : 'Da');
  } else if (x.tip === 'idee') {
    const y = x.x;
    const v = y.verificator;
    cap += chipVerdict(v) + '<span class="chip">' + esc(y.id) + '</span>';
    corp = '<h3>' + esc(y.titlu || '') + '</h3><div class="de-ce limitat">' + esc(y.idee || '') + '</div>' +
      (y.castig_estimat ? '<div class="mic">Ar aduce: <b>' + esc(y.castig_estimat) + '</b></div>' : '') +
      (y.mesaj_de_trimis ? '<div class="mic">Mesajul pentru ' + esc(y.destinatar || 'client') + '; după DA îl trimite Claude:</div><div class="bula-wa">' + esc(y.mesaj_de_trimis) + '</div>' : '');
    detalii = (v ? '<p class="pre">Verificatorul (' + esc(v.verdict || '') + '): ' + esc(v.motiv || '') + '</p>' + listaSt(v.corecturi) : '') +
      listaSt(y.cifre) + (y.calcul ? '<p class="pre">' + esc(y.calcul) + '</p>' : '') + listaSt(y.riscuri);
    butoane = bt('nu', 'nu', 'Nu') + bt('sari', 'gri', 'Mai târziu') + bt('da', 'da', 'Da, trimite');
  } else if (x.tip === 'intrebare') {
    const q = x.q;
    cap += '<span class="chip atentie">de la analist' + (x.urgent ? ' · urgent' : '') + '</span>' + (q.deschisa_din ? '<span class="chip">din ' + esc(ziSt(q.deschisa_din)) + '</span>' : '');
    corp = titluD(q.intrebare || q.text) + (q.recomandare ? '<div class="reco"><b>Recomandarea</b>' + esc(q.recomandare) + '</div>' : '');
    butoane = bt('nu', 'nu', 'Nu') + bt('altfel', 'gri', 'Altfel 🎙') + bt('da', 'da', q.recomandare ? 'Da, cum recomanzi' : 'Da');
  } else if (x.tip === 'mesaj') {
    const c = x.c;
    cap += '<span class="chip">către ' + esc(c.destinatar || 'client') + '</span>' + (c.urgenta ? '<span class="chip' + (/azi/i.test(c.urgenta) ? ' atentie' : '') + '">' + esc(c.urgenta) + '</span>' : '');
    corp = titluD(c.ce || ('Mesaj către ' + (c.destinatar || 'client'))) + '<div class="bula-wa">' + esc(c.mesaj || '') + '</div>' +
      '<div class="mic">Claude citește întâi conversația și nu-l trimite dacă ' + esc(c.destinatar || 'clientul') + ' a răspuns deja pe subiect.</div>';
    detalii = c.de_ce ? '<p class="pre">' + esc(c.de_ce) + '</p>' : '';
    butoane = bt('nu', 'nu', 'Nu trimit') + bt('schimba', 'gri', 'Schimbă 🎙') + bt('da', 'da', 'Trimite');
  } else if (x.tip === 'facut') {
    const d = x.d;
    cap += '<span class="chip atentie">pentru tine' + (d.urgenta ? ' · ' + esc(d.urgenta) : '') + '</span>';
    corp = titluD(d.ce) + (d.de_ce ? '<div class="de-ce">' + esc(d.de_ce) + '</div>' : '') + (d.castig ? '<div class="mic">Câștig: ' + esc(d.castig) + '</div>' : '');
    butoane = bt('sari', 'gri', 'Mai târziu') + bt('eu', 'gri', 'Am făcut eu') + bt('da', 'da', 'Fă-o, Claude');
  }
  return '<article class="decizie"><div class="cap">' + cap + '</div>' + corp +
    (detalii ? '<button type="button" class="detalii-buton" id="detalii-buton">Detalii ▾</button><div class="detalii-corp" id="detalii-corp" hidden>' + detalii + '</div>' : '') +
    '<div class="butoane-d">' + butoane + '</div></article>';
}

async function actiuneDecizie(x, d) {
  if (d === 'sari') { D.sarite += 1; D.i += 1; return deseneazaDecizia(); }
  if (x.tip === 'aprobare' && (d === 'da' || d === 'nu')) {
    return decisPrinTap(x, { tip: 'aprobare', id: x.p.id, raspuns: d }, (d === 'da' ? 'Aprobat: ' : 'Respins: ') + (x.p.client_nume || '') + ', ' + scurtEt(x.titlu));
  }
  if (x.tip === 'idee') {
    const y = x.x;
    if (d === 'da') return decisPrinTap(x, { tip: 'idee', id: y.id, act: 'da', mesaj_sha: await shaHex((y.mesaj_de_trimis || '').trim()) }, 'Da: Claude trimite ideea lui ' + (y.destinatar || 'client'));
    if (d === 'nu') return decisPrinTap(x, { tip: 'idee', id: y.id, act: 'nu' }, 'Respinsă: ' + scurtEt(y.titlu));
  }
  if (x.tip === 'intrebare') {
    const q = x.q;
    if (d === 'da') return decisPrinTap(x, { tip: 'intrebare', cheie: q.cheie, act: 'da' }, 'Da, notat pentru analist (' + (q.client_nume || '') + ')');
    if (d === 'nu') return decisPrinTap(x, { tip: 'intrebare', cheie: q.cheie, act: 'nu' }, 'Nu, notat pentru analist (' + (q.client_nume || '') + ')');
    if (d === 'altfel') return foaieRaspuns(x);
  }
  if (x.tip === 'mesaj') {
    const c = x.c;
    if (d === 'da') return decisPrinTap(x, { tip: 'mesaj', cheie: c.cheie, act: 'trimite', mesaj_sha: await shaHex((c.mesaj || '').trim()) }, 'Claude trimite mesajul către ' + (c.destinatar || 'client'));
    if (d === 'nu') return decisPrinTap(x, { tip: 'mesaj', cheie: c.cheie, act: 'nu' }, 'Oprit: mesajul către ' + (c.destinatar || 'client'));
    if (d === 'schimba') return foaieSchimba(x);
  }
  if (x.tip === 'facut') {
    if (d === 'da') return decisPrinTap(x, { tip: 'facut', cheie: x.d.cheie, act: 'claude' }, 'Claude o face acum: ' + scurtEt(x.d.ce));
    if (d === 'eu') return decisPrinTap(x, { tip: 'facut', cheie: x.d.cheie, act: 'eu' }, 'Bifat: ' + scurtEt(x.d.ce));
  }
  return undefined;
}

function decisPrinTap(x, desc, eticheta) {
  programeazaActiune(x.cheie, desc, eticheta);
  if (desc.tip === 'intrebare') D.raspunsuri += 1;
  D.decise += 1;
  D.i += 1;
  deseneazaDecizia();
}

function foaieRaspuns(x) {
  const q = x.q;
  strat('<h2>Răspunsul tău</h2><p class="text-2">' + esc(q.intrebare || q.text) + '</p>' +
    '<div class="compunere"><textarea id="raspuns-text" rows="4" maxlength="1500" placeholder="Scrie sau dictează. Ajunge direct la analist."></textarea>' +
    '<div class="butoane"><button class="buton" id="renunt" type="button">Renunț</button><button class="buton principal" id="trimite-raspuns" type="button">Trimite</button></div></div>' +
    '<button class="buton-legatura" id="la-claude" type="button">sau vorbește cu Claude despre asta ›</button>',
  () => {
    const ta = $('#raspuns-text');
    legaMicrofon(ta, $('#trimite-raspuns'));
    $('#renunt').onclick = inchideStrat;
    $('#trimite-raspuns').onclick = () => {
      const t = ta.value.trim();
      if (t.length < 2) { ta.focus(); return; }
      inchideStrat();
      decisPrinTap(x, { tip: 'intrebare', cheie: q.cheie, act: 'text', text: t }, 'Răspuns notat pentru analist (' + (q.client_nume || '') + ')');
    };
    $('#la-claude').onclick = () => { inchideStrat(); ciornaPentruClaude('La întrebarea analistului: „' + (q.text || '') + '”\n\nRăspunsul meu: ', q.client); };
  });
}

function foaieSchimba(x) {
  const c = x.c;
  strat('<h2>Ce schimb la mesaj?</h2><div class="ciorna">' + esc(c.mesaj || '') + '</div>' +
    '<div class="compunere spatiu-sus"><textarea id="schimba-text" rows="3" maxlength="1500" placeholder="De exemplu: mai scurt, fără partea cu bugetul, întreabă-l și de livrare."></textarea>' +
    '<div class="butoane"><button class="buton" id="renunt" type="button">Renunț</button><button class="buton principal" id="trimite-schimba" type="button">Dă-l lui Claude</button></div></div>' +
    '<p class="mic">Claude rescrie mesajul și ți-l arată la Claude. Pleacă doar după ce îi spui „da” acolo.</p>',
  () => {
    const ta = $('#schimba-text');
    legaMicrofon(ta, $('#trimite-schimba'));
    $('#renunt').onclick = inchideStrat;
    $('#trimite-schimba').onclick = () => {
      const t = ta.value.trim();
      if (t.length < 3) { ta.focus(); return; }
      inchideStrat();
      decisPrinTap(x, { tip: 'mesaj', cheie: c.cheie, act: 'schimba', instructiuni: t }, 'Claude rescrie mesajul către ' + (c.destinatar || 'client'));
    };
  });
}

/* ---------- deciziile pleacă după 5 secunde; „Anulează” le oprește ---------- */
function salveazaActiuni() {
  try { localStorage.setItem(CHEIE_ACTIUNI, JSON.stringify(inAsteptare.concat(inZbor).map((a) => ({ cheie: a.cheie, desc: a.desc, eticheta: a.eticheta, la: a.la })))); } catch (e) { /* plin */ }
}
function programeazaActiune(cheie, desc, eticheta) {
  const a = { cheie, desc, eticheta, la: Date.now() + ASTEAPTA_MS };
  inAsteptare.push(a);
  salveazaActiuni();
  a.timer = setTimeout(() => executaActiune(a), ASTEAPTA_MS);
  arataAnulare(a);
  actualizeazaInsigne();
}
function arataAnulare(a) {
  const el = $('#anulare');
  if (!el) return;
  el.innerHTML = '<span>' + esc(a.eticheta) + '</span><button type="button" id="anulare-buton">Anulează</button><i class="timp"></i>';
  el.hidden = false;
  clearTimeout(arataAnulare.t);
  arataAnulare.t = setTimeout(() => { el.hidden = true; }, ASTEAPTA_MS);
  $('#anulare-buton').onclick = () => {
    el.hidden = true;
    if (!inAsteptare.includes(a)) { toast('Prea târziu: a plecat deja.', true); return; }
    clearTimeout(a.timer);
    inAsteptare = inAsteptare.filter((y) => y !== a);
    salveazaActiuni();
    actualizeazaInsigne();
    toast('Anulat.');
    if (ruta().v === 'decide' && D.lista) {
      const k = D.lista.findIndex((y) => y.cheie === a.cheie);
      if (k >= 0) { D.i = k; D.decise = Math.max(0, D.decise - 1); if (a.desc.tip === 'intrebare') D.raspunsuri = Math.max(0, D.raspunsuri - 1); deseneazaDecizia(); }
    } else randeaza(false);
  };
}
function trimiteActiunea(d, keepalive) {
  const o = (body) => ({ method: 'POST', body, keepalive: !!keepalive });
  if (d.tip === 'aprobare') return api('/api/decizie', o({ id: d.id, raspuns: d.raspuns }));
  if (d.tip === 'idee') return api('/api/strategie', o({ id: d.id, act: d.act, motiv: d.motiv || '', mesaj_sha: d.mesaj_sha || '' }));
  if (d.tip === 'intrebare') return api('/api/raspuns', o({ cheie: d.cheie, act: d.act, text: d.text || '' }));
  if (d.tip === 'mesaj') return api('/api/ciorna', o({ cheie: d.cheie, act: d.act, mesaj_sha: d.mesaj_sha || '', instructiuni: d.instructiuni || '' }));
  if (d.tip === 'facut') return api('/api/facut', o({ cheie: d.cheie, act: d.act || 'eu' }));
  return Promise.reject(new Error('acțiune necunoscută'));
}
/* O decizie stă salvată până răspunde Mac-ul. Dacă aplicația se închide sau Mac-ul nu răspunde, se retrimite la pornire;
   serverul refuză singur o a doua decizie pe același lucru, deci retrimiterea nu dublează nimic. */
async function executaActiune(a, opt) {
  opt = opt || {};
  if (!inAsteptare.includes(a)) return;
  clearTimeout(a.timer);
  inAsteptare = inAsteptare.filter((y) => y !== a);
  inZbor.push(a);
  salveazaActiuni();
  Rezolvate.set(a.cheie, Date.now());
  let r;
  try {
    r = await trimiteActiunea(a.desc, opt.keepalive);
  } catch (e) {
    if (e instanceof EroareRetea) {   // rămâne salvată; pleacă la următoarea pornire
      if (!opt.reluare) toast('Nu ajung la Mac acum. „' + a.eticheta + '” pleacă singură când revine.', true);
      return;
    }
    r = { ok: false, eroare: e instanceof EroareAuth ? 'neautorizat' : (e.message || String(e)) };
    if (e instanceof EroareAuth) { inZbor = inZbor.filter((y) => y !== a); salveazaActiuni(); ecranNeautorizat(); return; }
  }
  inZbor = inZbor.filter((y) => y !== a);
  salveazaActiuni();
  let eroare = null;
  if (r && r.ok === false) eroare = r.eroare || 'nu s-a putut';
  else if (a.desc.tip === 'aprobare' && a.desc.raspuns === 'da' && r && r.status && r.status !== 'APLICAT') eroare = 'nu s-a aplicat (' + r.status + (r.eroare ? ': ' + r.eroare : '') + ')';
  if (eroare) {
    Rezolvate.delete(a.cheie);
    if (!opt.reluare) toast(a.eticheta + ': ' + eroare, true);   // la retrimitere, „are deja decizia” e normal
  } else if (a.desc.tip === 'idee' && r && r.eroare_fir) {
    toast('Claude n-a pornit trimiterea: ' + r.eroare_fir + '. O găsești la „Ce s-a făcut azi”.', true);
  }
  S.stareLa = 0;
  const v = ruta().v;
  if (v === 'azi' || v === 'ziua') randeaza(true); else actualizeazaInsigne();
}
function trimiteToateAcum(keepalive) { inAsteptare.slice().forEach((a) => { executaActiune(a, { keepalive: keepalive === true }); }); }
function reiaActiunileSalvate() {
  let l = [];
  try { l = JSON.parse(localStorage.getItem(CHEIE_ACTIUNI) || '[]') || []; } catch (e) { l = []; }
  l.forEach((x) => { if (x && x.desc) inAsteptare.push({ cheie: x.cheie, desc: x.desc, eticheta: x.eticheta, la: x.la }); });
  inAsteptare.slice().forEach((a) => { executaActiune(a, { reluare: true }); });
}

async function incarcaSistem() {
  const el = $('#sistem');
  const sc = $('#sistem-scurt');   // 03.12: rândul scurt de pe Azi
  if (!el && !sc) return;
  try {
    const x = await api('/api/sistem');
    const rand = (ok, t, d) => '<li><span class="semn ' + (ok ? 'ok' : 'rau') + '">' + (ok ? '✓' : '!') + '</span><span><b>' + esc(t) + '</b>' + (d ? '<small>' + esc(d) + '</small>' : '') + '</span></li>';
    let h = '<ul class="sistem">' +
      rand(true, 'Mac-ul și tunelul', 'răspund acum') +
      rand(!!x.punte_whatsapp, 'Puntea WhatsApp', x.punte_whatsapp ? 'pornită' : 'oprită: automatizările nu-ți pot scrie') +
      rand(!!x.pilot_actualizat && (Date.now() - new Date(x.pilot_actualizat)) < 30 * 3600e3, 'Pilotul', x.pilot_actualizat ? 'ultima rulare ' + ora(x.pilot_actualizat) : 'nu știu când a rulat') +
      rand(x.kill_switch === 'ON', 'Comutatorul pilotului', x.kill_switch || '—') +
      (x.ultimul_mesaj ? rand(true, 'Ultimul mesaj al automatizărilor', ora(x.ultimul_mesaj)) : '');
    const m = x.mac_detalii;
    let banda = '';
    if (m) {
      const lt = m.logare_terminal || {};
      const rc = m.remote_control || {};
      const la = m.logare_aplicatie || {};
      const valabila = !!lt.expira && !lt.expirata;
      const curand = valabila && lt.zile !== null && lt.zile < 5;
      h += rand(valabila && !curand, 'Logarea Claude pentru Remote Control',
        !lt.expira ? 'nu găsesc data de expirare' :
          lt.expirata ? 'expirată din ' + ora(lt.expira) + ': sesiunile noi de pe telefon și laptop pică' :
            'valabilă până ' + ora(lt.expira) + (curand ? ' (mai are ' + String(lt.zile).replace('.', ',') + ' zile)' : ''));
      h += rand(rc.ruleaza && rc.conectat && valabila, 'Remote Control (MacBook-SafeAds)',
        !rc.ruleaza ? 'serviciul e oprit' :
          (rc.stare || 'stare necunoscută') + (rc.sesiuni ? ' · sesiuni ' + rc.sesiuni : '') + (valabila ? '' : ' · sesiunile noi pică până la relogare'));
      h += rand(la.ok, 'Logarea aplicației Claude', la.ok ? 'în regulă' : 'cere Sign in la Mac (semnal din ' + (la.semnal || '?') + ')');
      h += '</ul><div class="butoane"><button class="buton mic-b' + (valabila && !curand ? '' : ' principal') + '" id="relogare">Reloghează Claude</button>' +
        '<button class="buton mic-b" id="reporneste-rc">Repornește Remote Control</button></div>';
      if (!valabila) banda = 'Remote Control nu merge: logarea Claude a expirat' + (lt.expira ? ' pe ' + ora(lt.expira) : '') + '. O refaci de aici, în două minute.';
      else if (curand) banda = 'Logarea Claude pentru Remote Control expiră ' + ora(lt.expira) + '. Refă-o acum, ca să nu pice.';
      else if (!rc.ruleaza) banda = 'Serviciul Remote Control e oprit pe Mac.';
      else if (!la.ok) banda = 'Aplicația Claude de pe Mac cere Sign in. Asta se face doar la Mac.';
    } else h += '</ul>';
    if (el) el.innerHTML = h;
    if (sc) {
      const pilotOk = !!x.pilot_actualizat && (Date.now() - new Date(x.pilot_actualizat)) < 30 * 3600e3;
      const ok = !banda && !!x.punte_whatsapp && pilotOk && x.kill_switch === 'ON';
      sc.innerHTML = '<span>Pilot, WhatsApp, Mac</span><span class="' + (ok ? 'ok-t' : 'rau-t') + '">' + (ok ? 'merg ✓' : 'ceva nu merge ›') + '</span>';
    }
    const bm = $('#banda-mac');
    if (bm) {
      bm.innerHTML = banda ? '<div class="eroare banda-mac"><span>' + esc(banda) + '</span>' + (m && (!m.logare_terminal.expira || m.logare_terminal.expirata || m.logare_terminal.zile < 5) ? '<button class="buton mic-b principal" id="relogare-sus">Reloghează</button>' : '') + '</div>' : '';
      const bs = $('#relogare-sus');
      if (bs) bs.onclick = () => deschideRelogare();
    }
    const br = $('#relogare');
    if (br) br.onclick = () => deschideRelogare();
    const bp = $('#reporneste-rc');
    if (bp) bp.onclick = () => confirmaRepornireRC(m && m.remote_control);
  } catch (e) {
    if (e instanceof EroareAuth) return;
    if (el) el.innerHTML = '<span class="mic">Nu pot verifica acum: ' + esc(e.message) + '</span>';
    if (sc) sc.innerHTML = '<span>Pilot, WhatsApp, Mac</span><span class="mic">nu pot verifica acum</span>';
  }
}
/* 02.12.2026: relogarea Claude din terminal, de pe telefon sau laptop. Pe Mac ruleaza `claude auth login`; linkul vine de acolo,
   iar codul afisat dupa logare merge direct inapoi la el. Nu se salveaza nicaieri. */
function eroareRelogare(text, dinNou) {
  strat('<h2>Relogarea n-a mers</h2><div class="eroare">' + esc(text || 'eroare necunoscută') + '</div>' +
    '<div class="butoane"><button class="buton" id="inchide">Închide</button>' + (dinNou ? '<button class="buton principal" id="din-nou">Încearcă din nou</button>' : '') + '</div>',
  () => {
    $('#inchide').onclick = () => { inchideStrat(); incarcaSistem(); };
    const d = $('#din-nou');
    if (d) d.onclick = () => deschideRelogare();
  });
}
function deschideRelogare() {
  strat('<h2>Reloghează Claude</h2><p class="mic">Pornesc logarea pe Mac…</p>', async () => {
    let r;
    try {
      r = await api('/api/mac/relogare', { method: 'POST', body: { actiune: 'porneste' } });
    } catch (e) {
      if (e instanceof EroareAuth) { inchideStrat(); return ecranNeautorizat(); }
      return eroareRelogare(e.message, true);
    }
    if (!r.ok || !r.url) return eroareRelogare(r.eroare, true);
    pasCodRelogare(r.url);
  });
}
function pasCodRelogare(url) {
  strat('<h2>Reloghează Claude</h2>' +
    '<ol class="pasi"><li>Apasă <b>Deschide pagina de logare</b>. Se deschide claude.com în browser; intră cu contul tău dacă ți-l cere, apoi apasă <b>Authorize</b>.</li>' +
    '<li>Pagina îți arată un cod. Copiază-l cu butonul de lângă el.</li>' +
    '<li>Revino aici, lipește codul și apasă <b>Trimite codul</b>.</li></ol>' +
    '<div class="butoane"><a class="buton principal" id="deschide-logare" href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">Deschide pagina de logare</a></div>' +
    '<button class="buton-asculta" id="copiaza-link">Nu se deschide? Copiază linkul și pune-l în browser</button>' +
    '<textarea id="cod-logare" class="voce-text cod-logare" placeholder="Lipește codul aici" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"></textarea>' +
    '<div class="butoane"><button class="buton" id="renunt">Renunț</button><button class="buton principal" id="trimite-cod">Trimite codul</button></div>' +
    '<p class="mic">Linkul merge 15 minute. Dacă închizi fereastra, apeși din nou „Reloghează” și primești același link. Codul ajunge direct la Claude pe Mac și nu se salvează nicăieri.</p>',
  () => {
    $('#copiaza-link').onclick = () => copiaza(url);
    $('#renunt').onclick = async () => {
      inchideStrat();
      try { await api('/api/mac/relogare', { method: 'POST', body: { actiune: 'anuleaza' } }); } catch (e) { /* nimic */ }
    };
    $('#trimite-cod').onclick = async () => {
      const cod = ($('#cod-logare').value || '').replace(/\s+/g, '');
      if (!cod) return toast('Lipește întâi codul de pe pagina de logare.', true);
      const b = $('#trimite-cod');
      b.disabled = true; $('#renunt').disabled = true; b.textContent = 'Verific…';
      let r;
      try {
        r = await api('/api/mac/relogare', { method: 'POST', body: { actiune: 'cod', cod } });
      } catch (e) {
        if (e instanceof EroareAuth) { inchideStrat(); return ecranNeautorizat(); }
        return eroareRelogare(e.message, true);
      }
      if (!r.ok) {
        if (r.reporneste) return eroareRelogare(r.eroare, true);
        b.disabled = false; $('#renunt').disabled = false; b.textContent = 'Trimite codul';
        return toast(r.eroare || 'Codul n-a mers.', true);
      }
      strat('<h2>Gata, Claude e logat din nou</h2><p>Logarea e valabilă până ' + esc(ora(r.expira)) + '. Sesiunile noi din MacBook-SafeAds merg iar, de pe telefon și de pe laptop, la fel și firele cu Claude din aplicația asta.</p>' +
        '<p class="mic">Dacă o sesiune nouă tot nu pornește în două minute, apasă „Repornește Remote Control”.</p>' +
        '<div class="butoane"><button class="buton principal" id="bine">Bine</button></div>',
      () => { $('#bine').onclick = () => { inchideStrat(); incarcaSistem(); }; });
    };
  });
}
function confirmaRepornireRC(rc) {
  const ses = rc && rc.sesiuni ? rc.sesiuni.split('/')[0] : '';
  strat('<h2>Repornești Remote Control?</h2><p>Serviciul MacBook-SafeAds de pe Mac se oprește și pornește la loc, în vreo 20 de secunde.</p>' +
    '<p class="mic">Se închid sesiunile pornite din MacBook-SafeAds de pe telefon sau laptop' + (ses ? ' (acum: ' + esc(ses) + ')' : '') + '; istoricul lor rămâne. Sesiunile din aplicația Claude de pe Mac nu sunt atinse. Dacă logarea e expirată, reloghează întâi: repornirea singură nu o repară.</p>' +
    '<div class="butoane"><button class="buton" id="renunt">Renunț</button><button class="buton pericol" id="confirm">Da, repornește</button></div>',
  () => {
    $('#renunt').onclick = inchideStrat;
    $('#confirm').onclick = async () => {
      $('#confirm').disabled = true; $('#renunt').disabled = true; $('#confirm').textContent = 'Repornesc…';
      try {
        const r = await api('/api/mac/reporneste-rc', { method: 'POST', body: {} });
        inchideStrat();
        toast(r.ok ? 'Remote Control a repornit și e conectat.' : (r.eroare || 'Repornirea n-a mers.'), !r.ok);
      } catch (e) {
        inchideStrat();
        if (e instanceof EroareAuth) return ecranNeautorizat();
        toast(e.message, true);
      }
      incarcaSistem();
    };
  });
}
function confirmaAnulare(p) {
  if (!p) return;
  strat('<h2>Anulezi schimbarea?</h2><p>' + descriereSchimbare(p) + '</p><p class="mic">Pilotul pune la loc valoarea de dinainte (' + num(p.de_la) + ' ' + unitate(p.unitate) + '), cu aceeași gardă. (' + esc(p.id) + ')</p>' +
    '<div class="butoane"><button class="buton" id="renunt">Renunț</button><button class="buton pericol" id="confirm">Da, anulează</button></div>',
  () => {
    $('#renunt').onclick = inchideStrat;
    $('#confirm').onclick = async () => {
      $('#confirm').disabled = true; $('#renunt').disabled = true; $('#confirm').textContent = 'Anulez…';
      try {
        const r = await api('/api/anuleaza', { method: 'POST', body: { id: p.id } });
        inchideStrat();
        toast(r.ok === false ? ('Nu s-a anulat: ' + (r.eroare || r.status || '')) : (p.id + ' anulată: ' + (r.status || 'gata')), r.ok === false);
        S.stareLa = 0;
        randeaza(true);
      } catch (e) {
        inchideStrat();
        if (e instanceof EroareAuth) return ecranNeautorizat();
        toast(e.message, true);
      }
    };
  });
}
/* ------------------------------------------------------------ CLIENTI */
const nf0 = new Intl.NumberFormat('ro-RO', { maximumFractionDigits: 0 });
const gol = (x) => x === null || x === undefined || (typeof x === 'number' && isNaN(x));
function n0(x) { return gol(x) ? '—' : nf0.format(Math.round(x)); }
function n2(x) { return gol(x) ? '—' : nf.format(x); }
function pct(x) { return gol(x) ? '—' : Math.round(x * 100) + '%'; }
function scurt(x) {
  if (gol(x)) return '—';
  const a = Math.abs(x);
  if (a >= 1e6) return nf.format(Math.round(x / 1e4) / 100) + ' mil.';
  if (a >= 1e4) return nf0.format(Math.round(x / 1e3)) + 'k';
  return nf0.format(Math.round(x));
}
function ziScurt(z) { const m = String(z || '').match(/^(\d{2})-(\d{2})$/); return m ? m[2] + '.' + m[1] : esc(z); }
const RITM = { PESTE_RITM: ['peste ritm', 'bine'], PE_RITM: ['pe ritm', 'bine'], SUB_RITM: ['sub ritm', 'atentie'], SUB_PODEA: ['sub prag', 'rau'] };
function chipRitm(s) {
  if (!s) return '';
  const r = RITM[s] || [String(s).toLowerCase().replace(/_/g, ' '), ''];
  return '<span class="chip ' + r[1] + '">' + esc(r[0]) + '</span>';
}
function et(k) {
  const lead = !!(k && k.lead);
  return {
    lead,
    volum: lead ? 'Leaduri luna asta' : 'Vânzări reale luna asta',
    val: (x) => lead ? n0(x) : n0(x) + ' lei',
    valScurt: (x) => lead ? n0(x) : scurt(x) + ' lei',
    ef: lead ? 'Cost pe lead, 7 zile' : 'ROAS real, 7 zile',
    efScurt: lead ? 'Cost/lead 7z' : 'ROAS 7z',
    efVal: (x) => lead ? n2(x) + ' lei' : n2(x),
    prag: (p) => gol(p) ? '' : (lead ? 'maxim ' + n2(p) + ' lei' : 'minim ' + n2(p)),
    efOk: (x, p) => (gol(x) || gol(p)) ? null : (lead ? x <= p : x >= p),
    unit: lead ? 'leaduri' : 'vânzări',
  };
}
function barProgres(k) {
  if (!k || !k.luna_tinta) return '';
  const f = Math.max(0, Math.min(1, (k.luna_facut || 0) / k.luna_tinta));
  const a = gol(k.asteptat_azi) ? null : Math.max(0, Math.min(1, k.asteptat_azi / k.luna_tinta));
  return '<div class="progres" role="img" aria-label="' + pct(f) + ' din țintă' + (a !== null ? ', așteptat până azi ' + pct(a) : '') + '">' +
    '<span class="p-umplere" data-w="' + (f * 100).toFixed(1) + '"></span>' +
    (a !== null ? '<span class="p-reper" data-l="' + (a * 100).toFixed(1) + '" title="unde ar trebui să fie azi"></span>' : '') + '</div>';
}
function aplicaLatimi(rad) {
  $$('[data-w]', rad).forEach((el) => { el.style.width = el.dataset.w + '%'; });
  $$('[data-l]', rad).forEach((el) => { el.style.left = el.dataset.l + '%'; });
}
function caleBara(x, y, w, h, r) {
  if (!(h > 0)) return '';
  r = Math.max(0, Math.min(r, w / 2, h));
  const b = y + h;
  const f = (v) => v.toFixed(2);
  return 'M' + f(x) + ',' + f(b) + 'V' + f(y + r) + 'Q' + f(x) + ',' + f(y) + ' ' + f(x + r) + ',' + f(y) + 'H' + f(x + w - r) +
    'Q' + f(x + w) + ',' + f(y) + ' ' + f(x + w) + ',' + f(y + r) + 'V' + f(b) + 'Z';
}
function maxRotund(m) {
  if (!(m > 0)) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(m)));
  for (const k of [1, 2, 2.5, 5, 10]) if (m <= k * p) return k * p;
  return 10 * p;
}
function sparkline(serie, k) {
  const s = (serie || []).slice(-14);
  if (!s.length) return '';
  const W = 140, H = 30, n = s.length, slot = W / n, bw = Math.max(2, slot - 2);
  const max = Math.max(1, ...s.map((d) => d.kpi || 0));
  const e = et(k);
  let h = '<svg class="spark" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(e.unit) + ' pe zi, ultimele ' + n + ' zile">';
  s.forEach((d, i) => {
    if (gol(d.kpi)) return;
    const bh = Math.max(d.kpi > 0 ? 1.5 : 0, (H - 2) * d.kpi / max);
    h += '<path class="g-bara" d="' + caleBara(i * slot + (slot - bw) / 2, H - bh, bw, bh, 2) + '"><title>' + ziScurt(d.zi) + ': ' + (e.lead ? n0(d.kpi) + ' leaduri' : n0(d.kpi) + ' lei') + '</title></path>';
  });
  return h + '</svg>';
}

/* grafic pe zile: o singura serie, o singura axa, tooltip la fiecare bara */
let graficeActive = [];
function graficZile(serie, cheie, k, titlu, clasa) {
  const lat = (main().clientWidth || 360) - (window.innerWidth >= 1040 ? 292 : 34);
  const W = Math.max(280, Math.min(720, lat)), H = W < 500 ? 180 : 210, pL = 46, pR = 8, pT = 14, pB = 28;
  const n = serie.length;
  if (!n) return '';
  const vals = serie.map((d) => d[cheie]).filter((v) => !gol(v));
  const max = maxRotund(Math.max(1, ...vals));
  const slot = (W - pL - pR) / n, bw = Math.max(2, slot - 2);
  const y = (v) => pT + (H - pT - pB) * (1 - v / max);
  const e = et(k);
  const lead = e.lead && cheie === 'kpi';
  let s = '<svg class="grafic" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(titlu) + '">';
  [0, 0.5, 1].forEach((f) => {
    const v = max * f, yy = y(v);
    s += '<line class="g-grila" x1="' + pL + '" x2="' + (W - pR) + '" y1="' + yy.toFixed(1) + '" y2="' + yy.toFixed(1) + '"/>';
    s += '<text class="g-ax" x="' + (pL - 8) + '" y="' + (yy + 4).toFixed(1) + '" text-anchor="end">' + (lead ? n0(v) : scurt(v)) + '</text>';
  });
  serie.forEach((d, i) => {
    const v = d[cheie];
    if (gol(v)) return;
    const yy = y(v), bh = (H - pB) - yy;
    s += '<path class="' + clasa + '" data-i="' + i + '" d="' + caleBara(pL + i * slot + (slot - bw) / 2, yy, bw, Math.max(v > 0 ? 1.5 : 0, bh), 4) + '"/>';
  });
  const pas = Math.max(1, Math.ceil(n / 7));
  serie.forEach((d, i) => {
    if ((n - 1 - i) % pas !== 0) return;
    s += '<text class="g-ax" x="' + (pL + i * slot + slot / 2).toFixed(1) + '" y="' + (H - 8) + '" text-anchor="middle">' + ziScurt(d.zi) + '</text>';
  });
  serie.forEach((d, i) => {
    s += '<rect class="g-hit" data-i="' + i + '" x="' + (pL + i * slot).toFixed(1) + '" y="' + pT + '" width="' + slot.toFixed(1) + '" height="' + (H - pT - pB + 6) + '"/>';
  });
  s += '</svg>';
  const id = 'g' + graficeActive.length;
  graficeActive.push({ id, serie, k, W, pL, slot });
  return '<div class="grafic-cutie" data-grafic="' + id + '">' + s + '<div class="g-tip" hidden></div></div>';
}
function textTip(d, k) {
  const e = et(k);
  const l = [];
  l.push('<b>' + ziScurt(d.zi) + '</b>');
  if (e.lead) {
    l.push(n0(d.kpi) + ' leaduri');
    l.push('cost ' + n0(d.cost) + ' lei');
    if (d.kpi > 0 && !gol(d.cost)) l.push(n2(d.cost / d.kpi) + ' lei/lead');
  } else {
    l.push('vânzări ' + n0(d.kpi) + ' lei');
    l.push('cost ' + n0(d.cost) + ' lei');
    if (d.cost > 0 && !gol(d.kpi)) l.push('ROAS ' + n2(d.kpi / d.cost));
  }
  return l.join('<br>');
}
function legaGrafice(rad) {
  graficeActive.forEach((g) => {
    const cutie = $('[data-grafic="' + g.id + '"]', rad);
    if (!cutie) return;
    const tip = $('.g-tip', cutie);
    const arata = (ev) => {
      const t = ev.target.closest('[data-i]');
      if (!t) return;
      const i = Number(t.dataset.i);
      const d = g.serie[i];
      if (!d) return;
      $$('.activ', cutie).forEach((x) => x.classList.remove('activ'));
      $$('path[data-i="' + i + '"]', cutie).forEach((x) => x.classList.add('activ'));
      tip.innerHTML = textTip(d, g.k);
      tip.hidden = false;
      const lat = cutie.clientWidth;
      const cx = ((g.pL + (i + 0.5) * g.slot) / g.W) * lat;
      tip.style.left = Math.max(4, Math.min(lat - tip.offsetWidth - 4, cx - tip.offsetWidth / 2)) + 'px';
    };
    cutie.addEventListener('pointermove', arata);
    cutie.addEventListener('pointerdown', arata);
    cutie.addEventListener('pointerleave', () => { tip.hidden = true; $$('.activ', cutie).forEach((x) => x.classList.remove('activ')); });
  });
}
function tabelZile(serie, k) {
  const e = et(k);
  const rows = serie.slice().reverse().map((d) => {
    const ef = e.lead ? (d.kpi > 0 && !gol(d.cost) ? n2(d.cost / d.kpi) : '—') : (d.cost > 0 && !gol(d.kpi) ? n2(d.kpi / d.cost) : '—');
    return '<tr><td>' + ziScurt(d.zi) + '</td><td>' + (e.lead ? n0(d.kpi) : n0(d.kpi)) + '</td><td>' + n0(d.cost) + '</td><td>' + ef + '</td></tr>';
  }).join('');
  return '<details><summary>Cifrele pe zile, ca tabel</summary><div class="tabel-cutie"><table class="tabel"><thead><tr><th>Ziua</th><th>' + (e.lead ? 'Leaduri' : 'Vânzări (lei)') + '</th><th>Cost (lei)</th><th>' + (e.lead ? 'Lei/lead' : 'ROAS') + '</th></tr></thead><tbody>' + rows + '</tbody></table></div></details>';
}

function cardClient(c) {
  const k = c.kpi;
  const e = et(k);
  let h = '<a class="card card-client" href="#/client/' + encodeURIComponent(c.slug) + '/status">';
  h += '<div class="rand"><div class="rand-st"><span class="emoji" aria-hidden="true">' + esc(c.emoji || '•') + '</span><span class="nume">' + esc(c.nume) + '</span></div>' +
    (c.urgente ? '<span class="chip rau">' + c.urgente + (c.urgente === 1 ? ' urgență' : ' urgențe') + '</span>' : '') + '</div>';
  h += '<div class="rand-st sub-rand">' + (c.stare ? '<span class="chip ' + stareClasa(c.stare) + '">' + esc(stareText(c.stare)) + '</span>' : '') + (k ? chipRitm(k.stare_ritm) : '') +
    (c.alerte_24h ? '<span class="chip">' + c.alerte_24h + (c.alerte_24h === 1 ? ' alertă' : ' alerte') + ' 24h</span>' : '') + '</div>';
  if (k) {
    h += '<div class="kpi-mare"><span class="eticheta">' + esc(e.volum) + '</span><div class="rand"><b>' + e.val(k.luna_facut) + '</b>' +
      (k.luna_tinta ? '<span class="mic">din ' + e.val(k.luna_tinta) + ' · ' + pct(k.luna_facut / k.luna_tinta) + '</span>' : '<span class="mic">fără țintă de volum</span>') + '</div></div>';
    h += barProgres(k);
    const ok = e.efOk(k.eficienta_7z, k.podea);
    h += '<div class="kpi-mici">' +
      '<span>' + esc(e.efScurt) + ' <b class="' + (ok === false ? 'txt-rau' : '') + '">' + e.efVal(k.eficienta_7z) + '</b>' + (gol(k.podea) ? '' : ' <span class="mic">' + esc(e.prag(k.podea)) + '</span>') + '</span>' +
      '<span>Ieri <b>' + e.valScurt(k.ieri && k.ieri.kpi) + '</b></span>' +
      (gol(k.fata_de_drum) ? '' : '<span>' + pct(k.fata_de_drum) + ' din drum</span>') +
      '</div>';
    h += sparkline(k.serie, k);
  } else if (c.linie) {
    h += '<div class="text-2">' + esc(c.linie) + '</div>';
  }
  return h + '</a>';
}

async function vedereClienti(id, fortat) {
  seteazaTitlu('Clienți');
  main().classList.add('lat');
  if (!S.stare) main().innerHTML = '<div class="incarcare">Se încarcă…</div>';
  const s = await incarcaStare(fortat);
  if (id !== randareId) return;
  seteazaActualizat(s.generat);
  const cl = s.clienti || [];
  const nr = (st) => cl.filter((c) => c.stare === st).length;
  const urg = cl.reduce((a, c) => a + (c.urgente || 0), 0);
  const filtru = S.filtruClienti || 'toti';
  let h = bandaOffline() + cardRezumatZi(s) + '<div class="rezumat-zi patru">' +
    '<div class="cifra"><b>' + nr('ROSU') + '</b><span>pe roșu</span></div>' +
    '<div class="cifra"><b>' + nr('GALBEN') + '</b><span>pe galben</span></div>' +
    '<div class="cifra"><b>' + nr('VERDE') + '</b><span>pe verde</span></div>' +
    '<div class="cifra"><b>' + urg + '</b><span>urgențe</span></div></div>';
  h += '<div class="bara-filtre"><input class="cauta" id="cauta-client" type="search" placeholder="Caută client" autocomplete="off">' +
    '<div class="filtre">' + [['toti', 'Toți'], ['rosu', 'Pe roșu'], ['urgent', 'Cu urgențe']].map(([v, t]) => '<button class="filtru' + (filtru === v ? ' activ' : '') + '" data-filtru="' + v + '">' + t + '</button>').join('') + '</div></div>';
  h += '<div class="grila-clienti" id="lista-clienti">' + cl.map((c) => '<div class="celula" data-nume="' + esc(c.nume.toLowerCase()) + '" data-stare="' + esc(c.stare || '') + '" data-urgente="' + (c.urgente || 0) + '">' + cardClient(c) + '</div>').join('') + '</div>';
  h += '<p class="mic">Vânzările sunt cele reale, din foaia de tracking a fiecărui client, până ieri. Bara arată cât s-a făcut din ținta lunii; liniuța e unde ar trebui să fie azi.</p>';
  main().innerHTML = h;
  aplicaLatimi(main());
  const aplicaFiltre = () => {
    const t = ($('#cauta-client').value || '').trim().toLowerCase();
    const f = S.filtruClienti || 'toti';
    $$('#lista-clienti .celula').forEach((el) => {
      let ok = !t || el.dataset.nume.includes(t);
      if (f === 'rosu') ok = ok && el.dataset.stare === 'ROSU';
      if (f === 'urgent') ok = ok && Number(el.dataset.urgente) > 0;
      el.hidden = !ok;
    });
  };
  const ar = $('#asculta-rezumat'); if (ar) ar.onclick = () => asculta(ar, textRezumatZi(S.stare));
  $('#cauta-client').oninput = aplicaFiltre;
  $$('[data-filtru]').forEach((b) => {
    b.onclick = () => {
      S.filtruClienti = b.dataset.filtru;
      $$('[data-filtru]').forEach((x) => x.classList.toggle('activ', x === b));
      aplicaFiltre();
    };
  });
  aplicaFiltre();
  programeaza(() => randeaza(true), 120000);
}

const SUBTABURI = [['status', 'Status'], ['urgent', 'Urgent'], ['facut', 'De făcut'], ['imbunatatit', 'De îmbunătățit'], ['strategie', 'Strategie'], ['claude', 'Claude']];

function meniuClienti(slugActiv, sub) {
  const cl = (S.stare && S.stare.clienti) || [];
  return '<nav class="meniu-clienti" aria-label="Clienți"><a class="mc-toti" href="#/clienti">Toți clienții</a>' + cl.map((c) =>
    '<a class="mc' + (c.slug === slugActiv ? ' activ' : '') + '" href="#/client/' + encodeURIComponent(c.slug) + '/' + sub + '"' + (c.slug === slugActiv ? ' aria-current="page"' : '') + '>' +
    '<span class="emoji" aria-hidden="true">' + esc(c.emoji || '•') + '</span><span class="mc-nume">' + esc(c.nume) + '</span>' +
    (c.urgente ? '<b class="mc-nr" aria-label="' + c.urgente + ' urgențe">' + c.urgente + '</b>' : '') + '</a>').join('') + '</nav>';
}

function deFacutAzi(c) { return (c.de_facut || []).filter((d) => d && typeof d === 'object' && /azi/i.test(String(d.urgenta || ''))); }

function itemDeFacut(d, i, slug) {
  if (!d || typeof d !== 'object') return '<li>' + esc(d) + '</li>';
  return '<li class="item-facut">' +
    '<div class="rand-st">' + (d.cine ? '<span class="chip">' + esc(d.cine) + '</span>' : '') + (d.urgenta ? '<span class="chip' + (/azi/i.test(d.urgenta) ? ' atentie' : '') + '">' + esc(d.urgenta) + '</span>' : '') + '</div>' +
    '<div class="ce">' + esc(d.ce) + '</div>' +
    (d.de_ce ? '<div class="mic">' + esc(d.de_ce) + '</div>' : '') +
    (d.castig_estimat ? '<div class="mic">câștig estimat: ' + esc(d.castig_estimat) + '</div>' : '') +
    (d.mesaj_ciorna ? '<div class="mic">către ' + esc(d.destinatar || '—') + '</div><div class="ciorna">' + esc(d.mesaj_ciorna) + '</div>' +
      '<div class="butoane"><button class="buton mic-b" data-copiaza-c="' + i + '">Copiază</button><button class="buton mic-b" data-wa-c="' + i + '">Deschide WhatsApp</button></div>' : '') +
    '<div class="butoane"><button class="buton mic-b" data-claude-facut="' + i + '">' + (/claude/i.test(d.cine || '') ? 'Cere-i lui Claude să o facă' : 'Discută cu Claude') + '</button></div>' +
    '</li>';
}

async function vedereClient(id, arg, fortat) {
  const [slug, subBrut] = String(arg || '').split('/');
  const sub = SUBTABURI.some(([v]) => v === subBrut) ? subBrut : 'status';
  if (!/^[a-z0-9-]{1,40}$/.test(slug)) { location.hash = '#/clienti'; return; }
  main().classList.add('lat');
  if (!S.stare) { try { await incarcaStare(false); } catch (e) { /* se vede mai jos */ } }
  if (!S.clienti[slug] || fortat || Date.now() - (S.clienti[slug]._la || 0) > 60000) {
    if (!S.clienti[slug]) main().innerHTML = meniuClienti(slug, sub) + '<div class="incarcare">Se încarcă…</div>';
    const d = await api('/api/client?slug=' + encodeURIComponent(slug));
    d._la = Date.now();
    S.clienti[slug] = d;
  }
  if (id !== randareId) return;
  const c = S.clienti[slug];
  const k = c.kpi;
  const e = et(k);
  seteazaTitlu(c.nume);
  graficeActive = [];
  const deAprobat = (c.propuneri || []).filter((p) => p.status === 'ASTEAPTA_DA' || p.status === 'AMANAT');
  const azi = deFacutAzi(c);
  const nrUrgent = deAprobat.length + azi.length;
  const nrImb = (c.idei || []).length + (c.evaluari || []).filter((x) => x && /nu a mers|par[tț]ial/i.test(x.verdict || '')).length;
  const nrFire = (c.fire || []).length;
  const numar = { urgent: nrUrgent, facut: (c.de_facut || []).length, imbunatatit: nrImb, claude: nrFire,
    strategie: (c.strategie || []).filter((x) => x.status === 'ASTEAPTA_DA').length };

  let h = '<div class="pagina-client">' + meniuClienti(slug, sub) + '<section class="continut-client">';
  h += '<div class="antet-client"><div class="rand"><div class="rand-st"><span class="emoji">' + esc(c.emoji || '') + '</span><h2>' + esc(c.nume) + '</h2></div>' +
    '<div class="rand-st">' + (c.stare ? '<span class="chip ' + stareClasa(c.stare) + '">' + esc(stareText(c.stare)) + '</span>' : '') + (k ? chipRitm(k.stare_ritm) : '') + '</div></div>' +
    '<div class="mic">' + (c.linie ? esc(c.linie) + ' · ' : '') + 'mod ' + esc(c.mod || '—') + ' · ' + (e.lead ? 'leaduri' : 'magazin') + ' · analiza din ' + esc(c.analiza_zi || '—') + (k ? ' · cifrele până ieri' : '') + '</div></div>';
  h += '<nav class="subtaburi" aria-label="Secțiuni client">' + SUBTABURI.map(([v, t]) => '<a href="#/client/' + encodeURIComponent(slug) + '/' + v + '" class="' + (v === sub ? 'activ' : '') + '"' + (v === sub ? ' aria-current="page"' : '') + '>' + t + (numar[v] ? ' <b class="nr' + (v === 'urgent' ? ' rau' : '') + '">' + numar[v] + '</b>' : '') + '</a>').join('') + '</nav>';

  if (sub === 'status') h += sectiuneStatus(c, k, e);
  else if (sub === 'urgent') h += sectiuneUrgent(c, deAprobat, azi);
  else if (sub === 'facut') h += sectiuneFacut(c);
  else if (sub === 'imbunatatit') h += sectiuneImbunatatit(c);
  else if (sub === 'strategie') h += sectiuneStrategie(c);
  else if (sub === 'claude') h += sectiuneClaude(c);
  h += '</section></div>';
  main().innerHTML = h;
  aplicaLatimi(main());
  legaGrafice(main());
  legaButoanePropuneri(main(), deAprobat);
  legaButoaneIdei(main(), c.strategie || []);
  const lista = c.de_facut || [];
  $$('[data-copiaza-c]').forEach((b) => { b.onclick = () => copiaza((lista[Number(b.dataset.copiazaC)] || {}).mesaj_ciorna || ''); });
  $$('[data-wa-c]').forEach((b) => { b.onclick = () => deschideWhatsApp((lista[Number(b.dataset.waC)] || {}).mesaj_ciorna || ''); });
  $$('[data-claude-facut]').forEach((b) => {
    b.onclick = () => {
      const d = lista[Number(b.dataset.claudeFacut)] || {};
      const fa = /claude/i.test(d.cine || '');
      ciornaPentruClaude((fa ? 'Fă asta de pe lista de azi: ' : 'Vreau să discutăm asta de pe lista de azi: ') + '„' + (d.ce || '') + '”\n\n', slug);
    };
  });
  $$('[data-q]').forEach((b) => { b.onclick = () => ciornaPentruClaude('La întrebarea analistului: „' + (c.intrebari || [])[Number(b.dataset.q)] + '”\n\nRăspunsul meu: ', slug); });
  $$('[data-idee]').forEach((b) => { b.onclick = () => { const d = (c.idei || [])[Number(b.dataset.idee)] || {}; ciornaPentruClaude('Despre ideea: „' + (typeof d === 'object' ? d.idee : d) + '”\n\n', slug); }; });
  if (sub === 'claude') legaCompunereClient(c);
  const activ = $('.meniu-clienti .mc.activ');
  if (activ && activ.scrollIntoView) activ.scrollIntoView({ block: 'nearest', inline: 'center' });
  if (!fortat) window.scrollTo(0, 0);
  programeaza(() => randeaza(true), 120000);
}

function dala(eticheta, valoare, sub, extra) {
  return '<div class="dala"><span class="eticheta">' + esc(eticheta) + '</span><b>' + valoare + '</b>' + (sub ? '<span class="mic">' + sub + '</span>' : '') + (extra || '') + '</div>';
}

function sectiuneStatus(c, k, e) {
  let h = '';
  if (k) {
    const ok = e.efOk(k.eficienta_7z, k.podea);
    const okAnt = e.efOk(k.z7_anterior && k.z7_anterior.roas, k.podea);
    h += '<div class="dale">';
    h += dala(e.volum, e.val(k.luna_facut), k.luna_tinta ? 'din ' + e.val(k.luna_tinta) + ' · ' + pct(k.luna_facut / k.luna_tinta) + (gol(k.asteptat_azi) ? '' : ' · așteptat azi ' + e.valScurt(k.asteptat_azi)) : 'fără țintă de volum pe lună', barProgres(k));
    h += dala('Ritmul', gol(k.fata_de_drum) ? '—' : pct(k.fata_de_drum) + ' din drum',
      (gol(k.proiectie) ? '' : 'proiecție la ritmul de 7 zile: ' + e.val(k.proiectie)) + (gol(k.necesar_pe_zi) ? '' : '<br>necesar ' + e.val(k.necesar_pe_zi) + '/zi, ritm ' + e.val(k.ritm_7z_pe_zi) + '/zi'));
    h += dala(e.ef, '<span class="' + (ok === false ? 'txt-rau' : ok ? 'txt-bine' : '') + '">' + e.efVal(k.eficienta_7z) + '</span>',
      [e.prag(k.podea), e.lead ? '' : (gol(k.z7_anterior && k.z7_anterior.roas) ? '' : 'săpt. trecută ' + n2(k.z7_anterior.roas)), gol(k.eficienta_luna) ? '' : 'luna: ' + e.efVal(k.eficienta_luna)].filter(Boolean).join(' · '));
    h += dala('Cost reclame luna asta', n0(k.cost_luna) + ' lei', (gol(k.cost_plan) ? '' : 'plan ' + n0(k.cost_plan) + ' lei') + (gol(k.buget_mediu_ramas_pe_zi) ? '' : ' · rămas ~' + n0(k.buget_mediu_ramas_pe_zi) + '/zi'));
    const ie = k.ieri || {};
    h += dala('Ieri' + (ie.zi ? ', ' + ziScurt(String(ie.zi).slice(5)) : ''), e.lead ? n0(ie.kpi) + ' leaduri' : n0(ie.kpi) + ' lei',
      'cost ' + n0(ie.cost) + ' lei' + (e.lead ? (ie.kpi > 0 ? ' · ' + n2(ie.cost / ie.kpi) + ' lei/lead' : '') : (ie.cost > 0 ? ' · ROAS ' + n2(ie.kpi / ie.cost) : '')));
    h += dala('Zile rămase în lună', n0(k.zile_ramase), (k.z7 && !gol(k.z7.kpi)) ? 'ultimele 7 zile: ' + e.val(k.z7.kpi) + ' la ' + n0(k.z7.cost) + ' lei cost' : '');
    h += '</div>';
    void okAnt;
    if (k.alte) h += '<div class="avert">' + esc(k.alte) + '</div>';
    if ((k.lipsa_7z || []).length) h += '<div class="avert">Zile fără date în foaie în ultima săptămână: ' + esc(k.lipsa_7z.join(', ')) + '</div>';
    if ((k.serie || []).length) {
      h += '<div class="card"><div class="rand"><h3>' + (e.lead ? 'Leaduri pe zi' : 'Vânzări reale pe zi (lei)') + '</h3><span class="mic">ultimele ' + k.serie.length + ' de zile</span></div>' +
        graficZile(k.serie, 'kpi', k, e.lead ? 'Leaduri pe zi' : 'Vânzări reale pe zi', 'g-bara') + '</div>';
      h += '<div class="card"><div class="rand"><h3>Cost reclame pe zi (lei)</h3><span class="mic">Meta + Google, fără TVA</span></div>' +
        graficZile(k.serie, 'cost', k, 'Cost reclame pe zi', 'g-bara-cost') + tabelZile(k.serie, k) + '</div>';
    }
  } else {
    h += '<div class="avert">Pentru clientul ăsta n-am găsit cifrele de tracking în dosarul de azi.</div>';
  }
  if (c.rezumat) h += '<div class="sectiune"><h2>Ce spune analistul</h2><span class="mic">' + esc(c.analiza_zi || '') + '</span></div><div class="card pre">' + esc(c.rezumat) + '</div>';
  if ((c.diagnostic || []).length) h += '<div class="sectiune"><h2>Diagnostic</h2></div><div class="card"><ul class="lista">' + c.diagnostic.map((x) => '<li>' + esc(x) + '</li>').join('') + '</ul></div>';
  if ((c.actiuni || []).length) h += '<div class="sectiune"><h2>Ce a propus azi</h2></div><div class="card"><ul class="lista">' + c.actiuni.map((x) => '<li>' + esc(x) + '</li>').join('') + '</ul></div>';
  return h;
}

function sectiuneUrgent(c, deAprobat, azi) {
  let h = '';
  h += '<div class="sectiune"><h2>Așteaptă DA-ul tău</h2><span class="mic">' + deAprobat.length + '</span></div>';
  h += deAprobat.length ? deAprobat.map((p) => cardPropunere(p)).join('') : '<div class="gol">Nimic de aprobat la clientul ăsta.</div>';
  const lista = c.de_facut || [];
  h += '<div class="sectiune"><h2>De făcut azi</h2><span class="mic">' + azi.length + '</span></div>';
  h += azi.length ? '<div class="card"><ul class="lista-facut">' + azi.map((d) => itemDeFacut(d, lista.indexOf(d), c.slug)).join('') + '</ul></div>' : '<div class="gol">Nimic marcat pentru azi.</div>';
  const q = c.intrebari || [];
  h += '<div class="sectiune"><h2>Întrebări pentru tine</h2><span class="mic">' + q.length + '</span></div>';
  h += q.length ? '<div class="card">' + q.map((x, i) => '<div class="intrebare"><div class="pre">' + esc(x) + '</div><div class="butoane"><button class="buton mic-b" data-q="' + i + '">Răspunde</button></div></div>').join('') + '</div>' : '<div class="gol">Nicio întrebare.</div>';
  const al = c.alerte || [];
  h += '<div class="sectiune"><h2>Alertele automatizărilor</h2><span class="mic">ultimele 3 zile · ' + al.length + '</span></div>';
  h += al.length ? al.map((m) => '<div class="card mesaj-feed"><div class="mic">' + ora(m.ts) + '</div><div class="pre">' + esc(String(m.text || '').replace(/^🤖\s*/, '')) + '</div></div>').join('') : '<div class="gol">Nicio alertă în ultimele 3 zile.</div>';
  return h;
}

function sectiuneFacut(c) {
  const lista = c.de_facut || [];
  const andrei = lista.filter((d) => d && typeof d === 'object' && /andrei/i.test(d.cine || ''));
  const restul = lista.filter((d) => !(d && typeof d === 'object' && /andrei/i.test(d.cine || '')));
  let h = '';
  h += '<div class="sectiune"><h2>Pentru tine</h2><span class="mic">' + andrei.length + '</span></div>';
  h += andrei.length ? '<div class="card"><ul class="lista-facut">' + andrei.map((d) => itemDeFacut(d, lista.indexOf(d), c.slug)).join('') + '</ul></div>' : '<div class="gol">Nimic pentru tine.</div>';
  h += '<div class="sectiune"><h2>Pentru Claude și pilot</h2><span class="mic">' + restul.length + '</span></div>';
  h += restul.length ? '<div class="card"><ul class="lista-facut">' + restul.map((d) => itemDeFacut(d, lista.indexOf(d), c.slug)).join('') + '</ul></div>' : '<div class="gol">Nimic.</div>';
  return h;
}

function sectiuneImbunatatit(c) {
  let h = '';
  const idei = c.idei || [];
  h += '<div class="sectiune"><h2>Idei de creștere</h2><span class="mic">' + idei.length + '</span></div>';
  h += idei.length ? idei.map((d, i) => '<div class="card">' + (typeof d === 'object' && d ? '<div class="titlu-card">' + esc(d.idee) + '</div>' + (d.cifra ? '<div class="text-2">' + esc(d.cifra) + '</div>' : '') + (d.pas_urmator ? '<div class="mic">pasul următor: ' + esc(d.pas_urmator) + '</div>' : '') : '<div>' + esc(d) + '</div>') +
    '<div class="butoane"><button class="buton mic-b" data-idee="' + i + '">Discută cu Claude</button></div></div>').join('') : '<div class="gol">Nicio idee azi.</div>';
  const ev = (c.evaluari || []).filter((x) => x && typeof x === 'object');
  const nuAMers = ev.filter((x) => /nu a mers|par[tț]ial/i.test(x.verdict || ''));
  const aMers = ev.filter((x) => !/nu a mers|par[tț]ial/i.test(x.verdict || ''));
  h += '<div class="sectiune"><h2>Ce n-a mers</h2><span class="mic">' + nuAMers.length + '</span></div>';
  h += nuAMers.length ? '<div class="card"><ul class="lista">' + nuAMers.map((x) => '<li><span class="chip rau">' + esc(x.verdict) + '</span> ' + esc(x.ref) + '<div class="mic">' + esc(x.cifre) + '</div></li>').join('') + '</ul></div>' : '<div class="gol">Nimic ratat în evaluările de azi.</div>';
  if (aMers.length) h += '<details><summary>Ce a mers (' + aMers.length + ')</summary><div class="card"><ul class="lista">' + aMers.map((x) => '<li><span class="chip bine">' + esc(x.verdict) + '</span> ' + esc(x.ref) + '<div class="mic">' + esc(x.cifre) + '</div></li>').join('') + '</ul></div></details>';
  if ((c.verdicte || []).length) h += '<details><summary>Verdictele verificatorului azi (' + c.verdicte.length + ')</summary><div class="card"><ul class="lista">' + c.verdicte.map((v) => '<li><span class="chip ' + verdictClasa(v.verdict) + '">' + esc(v.verdict) + '</span> ' + esc(v.id) + ' · ' + esc(v.actiune) + '</li>').join('') + '</ul></div></details>';
  const istoric = (c.propuneri || []).filter((p) => p.status !== 'ASTEAPTA_DA' && p.status !== 'AMANAT');
  if (istoric.length) h += '<details><summary>Schimbările din ultimele 10 zile (' + istoric.length + ')</summary><div class="card"><ul class="lista">' + istoric.map((p) => '<li><span class="chip ' + (p.status === 'APLICAT' ? 'bine' : (p.status === 'RESPINS' || p.status === 'BLOCAT' || String(p.status).startsWith('ESUAT')) ? 'rau' : '') + '">' + esc(p.status) + '</span> ' + esc(p.id) + ' · ' + esc(p.scurt || p.nume || tip(p.tip)) + (gol(p.de_la) ? '' : ' · ' + num(p.de_la) + ' → ' + num(p.la) + ' ' + unitate(p.unitate)) + '</li>').join('') + '</ul></div></details>';
  return h;
}

const INTREBARI_RAPIDE = [
  'Scrie-mi un mesaj de status pentru client, pe stilul meu, fără diacritice, gata de trimis pe WhatsApp. Nu-l trimite.',
  'Ce e cel mai important de făcut azi la clientul ăsta?',
  'De ce e pe roșu și ce schimbăm ca să iasă?',
  'Cum stăm față de ținta lunii și ce trebuie să se întâmple până la final?',
  'Ce idei de creștere ai pentru săptămâna asta?',
];

function sectiuneClaude(c) {
  const ciorna = sessionStorage.getItem('panou.ciorna.c.' + c.slug) || '';
  let h = '<div class="card compunere"><label class="mic" for="text-client">Mesaj către Claude despre ' + esc(c.nume) + ' (o sesiune nouă pe Mac, care știe de ce client e vorba)</label>' +
    '<textarea id="text-client" placeholder="Ce vrei să afli sau să se facă la ' + esc(c.nume) + '?">' + esc(ciorna) + '</textarea>' +
    '<div class="rapide">' + INTREBARI_RAPIDE.map((q, i) => '<button class="filtru" data-rapid="' + i + '">' + esc(q) + '</button>').join('') + '</div>' +
    '<div class="rand"><span class="mic">Răspunsul apare în fir, aici și la Claude.</span><button class="buton principal" id="trimite-client">Trimite</button></div></div>';
  const fire = c.fire || [];
  h += '<div class="sectiune"><h2>Conversațiile despre ' + esc(c.nume) + '</h2><span class="mic">' + fire.length + '</span></div>';
  h += fire.length ? fire.map((f) => cardFir(f)).join('') : '<div class="gol">Nicio conversație încă.</div>';
  return h;
}

function legaCompunereClient(c) {
  const ta = $('#text-client');
  if (!ta) return;
  const cheie = 'panou.ciorna.c.' + c.slug;
  ta.oninput = () => sessionStorage.setItem(cheie, ta.value);
  legaMicrofon(ta, $('#trimite-client'));
  if (ta.value) { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }
  $$('[data-rapid]').forEach((b) => { b.onclick = () => { ta.value = INTREBARI_RAPIDE[Number(b.dataset.rapid)]; sessionStorage.setItem(cheie, ta.value); ta.focus(); }; });
  $$('[data-fir]').forEach((el) => { el.onclick = () => { location.hash = '#/fir/' + el.dataset.fir; }; });
  $('#trimite-client').onclick = async () => {
    const text = ta.value.trim();
    if (!text) { toast('Scrie întâi mesajul.', true); return; }
    $('#trimite-client').disabled = true;
    try {
      const r = await api('/api/comanda', { method: 'POST', body: { text, client: c.slug } });
      if (r.ok === false) throw new Error(r.eroare || 'nu s-a trimis');
      sessionStorage.removeItem(cheie);
      S.fireLa = 0;
      delete S.clienti[c.slug];
      location.hash = '#/fir/' + r.fir;
    } catch (e) {
      if (e instanceof EroareAuth) return ecranNeautorizat();
      toast(e.message, true);
      $('#trimite-client').disabled = false;
    }
  };
}

/* ------------------------------------------------------------ MESAJE */
async function vedereMesaje(id, fortat) {
  seteazaTitlu('Mesaje');
  if (!S.mesaje || fortat || Date.now() - S.mesajeLa > 30000) {
    if (!S.mesaje) main().innerHTML = '<div class="incarcare">Se încarcă…</div>';
    S.mesaje = (await api('/api/mesaje')).mesaje || [];
    S.mesajeLa = Date.now();
  }
  if (id !== randareId) return;
  const vazutLa = mesajeVazuteLa();
  if (S.mesaje[0] && S.mesaje[0].ts) { try { localStorage.setItem('panou.mesaje.vazut', S.mesaje[0].ts); } catch (e) { /* ignor */ } }
  actualizeazaInsigne();
  seteazaActualizat(new Date(S.mesajeLa).toISOString());
  let h = '<input class="cauta" id="cauta-mesaj" type="search" placeholder="Caută în mesaje (client, cuvânt)" autocomplete="off" value="' + esc(S.cauta) + '">';
  h += '<p class="mic">Ce ți-au trimis automatizările pe WhatsApp, cele mai noi primele.</p><div id="feed"></div>';
  main().innerHTML = h;
  const deseneaza = () => {
    const t = S.cauta.trim().toLowerCase();
    const lista = S.mesaje.filter((m) => !t || (m.text || '').toLowerCase().includes(t)).slice(0, 150);
    let out = '';
    let ziCurenta = '';
    lista.forEach((m) => {
      const z = ziua(m.ts);
      if (z !== ziCurenta) { out += '<div class="zi-feed">' + esc(z) + '</div>'; ziCurenta = z; }
      out += '<div class="card mesaj-feed' + (vazutLa && m.ts > vazutLa ? ' nou' : '') + '"><div class="mic">' + ora(m.ts) + (vazutLa && m.ts > vazutLa ? ' · <b class="nou-et">nou</b>' : '') + '</div><div class="pre">' + esc(String(m.text || '').replace(/^🤖\s*/, '')) + '</div></div>';
    });
    $('#feed').innerHTML = out || '<div class="gol">Niciun mesaj.</div>';
  };
  deseneaza();
  $('#cauta-mesaj').oninput = (e) => { S.cauta = e.target.value; deseneaza(); };
  programeaza(() => randeaza(true), 120000);
}


/* text din raspunsurile lui Claude: intai escape, apoi doar **ingrosat**, `cod`, titluri si liniute (sigur, fara HTML din afara) */
function textBogat(t) {
  return String(t == null ? '' : t).split('\n').map((l) => {
    let x = esc(l);
    x = x.replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>');
    if (/^#{1,4}\s+/.test(l)) return '<b>' + x.replace(/^#{1,4}\s+/, '') + '</b>';
    if (/^\s*[-*]\s+/.test(l)) return x.replace(/^\s*[-*]\s+/, '• ');
    return x;
  }).join('\n');
}
/* ------------------------------------------------------------ CLAUDE */
function cardFir(f, cuClient) {
  const nou = f.ultim_de === 'claude' && (!vazut[f.id] || vazut[f.id] < f.actualizat);
  const chip = f.stare === 'lucreaza' ? '<span class="chip atentie">lucrează</span>' : f.stare === 'eroare' ? '<span class="chip rau">eroare</span>' : nou ? '<span class="chip bine">răspuns nou</span>' : '<span class="chip">gata</span>';
  return '<div class="card apasabil" data-fir="' + esc(f.id) + '"><div class="rand"><b class="titlu-card">' + esc(f.titlu) + '</b>' + chip + '</div>' +
    '<div class="mic">' + (cuClient && f.client_nume ? esc(f.client_nume) + ' · ' : '') + ora(f.actualizat) + ' · ' + f.nr + ' mesaje</div>' +
    (f.stare === 'lucreaza' && f.pas ? '<div class="lucreaza"><span class="punct-anim"></span>' + esc(f.pas) + '</div>' : '<div class="text-2">' + esc((f.ultim || '').slice(0, 180)) + '</div>') + '</div>';
}

async function vedereClaude(id, fortat) {
  seteazaTitlu('Claude');
  if (!S.fire) main().innerHTML = '<div class="incarcare">Se încarcă…</div>';
  const fire = await incarcaFire(fortat);
  if (id !== randareId) return;
  const ciorna = sessionStorage.getItem('panou.ciorna') || '';
  let h = '<div class="card compunere"><label class="mic" for="text-nou">Mesaj nou către Claude (o sesiune nouă pe Mac)</label>' +
    '<textarea id="text-nou" placeholder="Ex.: Urcă bugetul la Mobila Luna SALES la 910 dacă ROAS-ul de ieri ține." >' + esc(ciorna) + '</textarea>' +
    '<div class="rand"><span class="mic">Răspunsul apare aici, în fir.</span><button class="buton principal" id="trimite">Trimite</button></div></div>';
  h += '<div class="sectiune"><h2>Conversații</h2><span class="mic">' + fire.length + '</span></div>';
  h += fire.length ? fire.map((f) => cardFir(f, true)).join('') : '<div class="gol">Nicio conversație încă.</div>';
  main().innerHTML = h;
  const ta = $('#text-nou');
  ta.oninput = () => sessionStorage.setItem('panou.ciorna', ta.value);
  legaMicrofon(ta, $('#trimite'));
  if (ciorna) { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }
  $('#trimite').onclick = async () => {
    const text = ta.value.trim();
    if (!text) { toast('Scrie întâi mesajul.', true); return; }
    $('#trimite').disabled = true;
    try {
      const r = await api('/api/comanda', { method: 'POST', body: { text } });
      if (r.ok === false) throw new Error(r.eroare || 'nu s-a trimis');
      sessionStorage.removeItem('panou.ciorna');
      S.fireLa = 0;
      location.hash = '#/fir/' + r.fir;
    } catch (e) {
      if (e instanceof EroareAuth) return ecranNeautorizat();
      toast(e.message, true);
      $('#trimite').disabled = false;
    }
  };
  $$('[data-fir]').forEach((el) => { el.onclick = () => { location.hash = '#/fir/' + el.dataset.fir; }; });
  if (fire.some((f) => f.stare === 'lucreaza')) programeaza(() => randeaza(true), 5000);
  else programeaza(() => randeaza(true), 60000);
}

async function vedereFir(id, fid, fortat) {
  if (!/^F-\d{1,6}$/.test(fid)) { location.hash = '#/claude'; return; }
  const f = await api('/api/fir?id=' + encodeURIComponent(fid));
  if (id !== randareId) return;
  seteazaTitlu(f.client_nume || f.titlu || fid);
  vazut[fid] = f.actualizat;
  try { localStorage.setItem(CHEIE_VAZUT, JSON.stringify(vazut)); } catch (e) { /* ignor */ }
  const eraJos = (window.innerHeight + window.scrollY) >= (document.body.scrollHeight - 80);
  const ciornaVeche = $('#text-urmare') ? $('#text-urmare').value : (sessionStorage.getItem('panou.urmare.' + fid) || '');
  let h = (f.client ? '<div class="rand-st inapoi"><a class="buton mic-b" href="#/client/' + encodeURIComponent(f.client) + '/claude">← ' + esc(f.client_nume || f.client) + '</a><span class="mic">' + esc(f.titlu || '') + '</span></div>' : '') +
    '<div class="fir-bule">' + (f.mesaje || []).map((m, i) => '<div class="bula ' + esc(m.de) + '">' + (m.de === 'claude' ? textBogat(m.text) : esc(m.text)) + '<span class="ora">' + (m.de === 'claude' ? 'Claude · ' : m.de === 'sistem' ? '' : 'Tu · ') + ora(m.ts) + '</span>' + (m.de === 'claude' ? '<button class="buton-asculta" data-asculta="' + i + '">▶ Ascultă</button>' : '') + '</div>').join('') + '</div>';
  if (f.stare === 'lucreaza') h += '<div class="lucreaza"><span class="punct-anim"></span>' + esc(f.pas || 'lucrează…') + '</div>';
  h += '<div class="compunere-fixa"><div class="rand"><textarea id="text-urmare" placeholder="' + (f.stare === 'lucreaza' ? 'Aștept să termine…' : 'Răspunde în același fir') + '"></textarea><button class="buton principal" id="trimite-urmare"' + (f.stare === 'lucreaza' ? ' disabled' : '') + '>Trimite</button></div></div>';
  main().innerHTML = h;
  const ta = $('#text-urmare');
  ta.value = ciornaVeche;
  ta.oninput = () => sessionStorage.setItem('panou.urmare.' + fid, ta.value);
  legaMicrofon(ta, $('#trimite-urmare'));
  $$('[data-asculta]').forEach((b) => { b.onclick = () => asculta(b, (f.mesaje || [])[Number(b.dataset.asculta)].text || ''); });
  $('#trimite-urmare').onclick = async () => {
    const text = ta.value.trim();
    if (!text) return;
    $('#trimite-urmare').disabled = true;
    try {
      const r = await api('/api/comanda', { method: 'POST', body: { text, fir: fid } });
      if (r.ok === false) throw new Error(r.eroare || 'nu s-a trimis');
      sessionStorage.removeItem('panou.urmare.' + fid);
      ta.value = '';
      S.fireLa = 0;
      randeaza(true);
    } catch (e) {
      if (e instanceof EroareAuth) return ecranNeautorizat();
      toast(e.message, true);
      $('#trimite-urmare').disabled = false;
    }
  };
  if (eraJos || !fortat) window.scrollTo(0, document.body.scrollHeight);
  if (f.stare === 'lucreaza') programeaza(() => randeaza(true), 3000);
  S.fireLa = 0;
  incarcaFire(true).catch(() => {});
}

function programeaza(fn, ms) {
  clearTimeout(temporizator);
  temporizator = setTimeout(() => { if (document.visibilityState === 'visible' && $('#strat').hidden) fn(); else programeaza(fn, ms); }, ms);
}


/* ------------------------------------------------------------ VOCE: dictare, comenzi vocale, ascultare */
async function apiSunet(blob) {
  let r;
  try {
    r = await fetch(cfg.api + '/api/voce', {
      method: 'POST', cache: 'no-store', referrerPolicy: 'no-referrer', body: blob,
      headers: { Authorization: 'Bearer ' + cfg.cheie, 'ngrok-skip-browser-warning': '1', 'Content-Type': blob.type || 'audio/webm' },
    });
  } catch (e) { throw new Error('Nu ajung la Mac ca să transcriu.'); }
  if (r.status === 401) throw new EroareAuth('neautorizat');
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.eroare || ('Eroare ' + r.status));
  return j.text || '';
}
async function apiCiteste(text) {
  let r;
  try {
    r = await fetch(cfg.api + '/api/citeste', {
      method: 'POST', cache: 'no-store', referrerPolicy: 'no-referrer', body: JSON.stringify({ text }),
      headers: { Authorization: 'Bearer ' + cfg.cheie, 'ngrok-skip-browser-warning': '1', 'Content-Type': 'application/json' },
    });
  } catch (e) { throw new Error('Nu ajung la Mac.'); }
  if (r.status === 401) throw new EroareAuth('neautorizat');
  if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.eroare || ('Eroare ' + r.status)); }
  return r.blob();
}

const Mic = {
  rec: null, flux: null, bucati: [], start: 0, oprireAuto: null,
  activ() { return !!this.rec; },
  async porneste() {
    if (!navigator.mediaDevices || !window.MediaRecorder) throw new Error('Browserul ăsta nu poate înregistra.');
    this.flux = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    const tip = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'].find((t) => MediaRecorder.isTypeSupported(t));
    this.rec = new MediaRecorder(this.flux, tip ? { mimeType: tip } : undefined);
    this.bucati = [];
    this.rec.ondataavailable = (e) => { if (e.data && e.data.size) this.bucati.push(e.data); };
    this.rec.start(250);
    this.start = Date.now();
    this.oprireAuto = setTimeout(() => { if (this.rec && this.laOprireAuto) this.laOprireAuto(); }, 180000);
  },
  opreste() {
    clearTimeout(this.oprireAuto);
    return new Promise((res) => {
      const rec = this.rec;
      if (!rec) return res(null);
      rec.onstop = () => {
        const blob = new Blob(this.bucati, { type: (rec.mimeType || 'audio/webm').split(';')[0] });
        this.inchide();
        res(blob.size > 800 ? blob : null);
      };
      try { rec.stop(); } catch (e) { this.inchide(); res(null); }
    });
  },
  inchide() {
    if (this.flux) this.flux.getTracks().forEach((t) => t.stop());
    this.flux = null; this.rec = null; this.bucati = [];
  },
  secunde() { return Math.floor((Date.now() - this.start) / 1000); },
};
function durataText(s) { return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }

const ICON_MIC = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';

/* butonul de dictare de langa „Trimite”: textul vorbit intra in caseta, il verifici, apoi trimiti */
function legaMicrofon(ta, butonTrimite) {
  if (!ta || !butonTrimite || !window.MediaRecorder) return;
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'buton buton-mic';
  b.setAttribute('aria-label', 'Dictează');
  b.innerHTML = ICON_MIC + '<span class="mic-text">Dictează</span>';
  butonTrimite.parentNode.insertBefore(b, butonTrimite);
  let ceas = null;
  const gata = () => { clearInterval(ceas); b.classList.remove('inregistreaza'); b.disabled = false; b.querySelector('.mic-text').textContent = 'Dictează'; };
  const opreste = async () => {
    clearInterval(ceas);
    b.disabled = true;
    b.classList.remove('inregistreaza');
    b.querySelector('.mic-text').textContent = 'Transcriu…';
    try {
      const blob = await Mic.opreste();
      if (!blob) { toast('N-am prins nimic.', true); return gata(); }
      const text = await apiSunet(blob);
      if (!text) { toast('N-am înțeles nimic din înregistrare.', true); return gata(); }
      ta.value = (ta.value.trim() ? ta.value.replace(/\s+$/, '') + ' ' : '') + text;
      ta.dispatchEvent(new Event('input'));
      ta.focus();
      gata();
      if (localStorage.getItem('panou.voce.auto') === '1') butonTrimite.click();
    } catch (e) {
      gata();
      if (e instanceof EroareAuth) return ecranNeautorizat();
      toast(e.message, true);
    }
  };
  b.onclick = async () => {
    if (b.classList.contains('inregistreaza')) return opreste();
    if (Mic.activ()) return;
    try {
      await Mic.porneste();
    } catch (e) {
      toast(e.name === 'NotAllowedError' ? 'Microfonul e blocat: dă voie din setările browserului.' : (e.message || 'Microfonul nu pornește.'), true);
      return;
    }
    Mic.laOprireAuto = opreste;
    b.classList.add('inregistreaza');
    b.querySelector('.mic-text').textContent = '0:00 · Stop';
    ceas = setInterval(() => { b.querySelector('.mic-text').textContent = durataText(Mic.secunde()) + ' · Stop'; }, 500);
  };
}

/* comanda vocala din orice pagina (butonul rotund): vorbesti, vezi ce am inteles, apoi o trimiti lui Claude */
function clientDinPagina() {
  const r = ruta();
  if (r.v === 'client') return String(r.arg || '').split('/')[0] || null;
  return null;
}
function gasesteClient(text) {
  const cl = (S.stare && S.stare.clienti) || [];
  const t = text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  let best = null;
  cl.forEach((c) => {
    const n = c.nume.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    const scurt = n.replace(/\.(ro|eu|com)$/, '').split(/\s+/)[0];
    if (t.includes(n) || (scurt.length >= 4 && t.includes(scurt))) {
      if (!best || n.length > best.n.length) best = { c, n };
    }
  });
  return best ? best.c : null;
}
async function comandaVocala() {
  if (Mic.activ()) return;
  try {
    await Mic.porneste();
  } catch (e) {
    toast(e.name === 'NotAllowedError' ? 'Microfonul e blocat: dă voie din setările browserului.' : (e.message || 'Microfonul nu pornește.'), true);
    return;
  }
  const slug = clientDinPagina();
  const cl = slug && S.stare ? (S.stare.clienti || []).find((c) => c.slug === slug) : null;
  let ceas = null;
  const opreste = async () => {
    clearInterval(ceas);
    $('#voce-stare').textContent = 'Transcriu…';
    $('#voce-stop').disabled = true;
    try {
      const blob = await Mic.opreste();
      if (!blob) { inchideStrat(); toast('N-am prins nimic.', true); return; }
      const text = await apiSunet(blob);
      if (!text) { inchideStrat(); toast('N-am înțeles nimic.', true); return; }
      arataComandaVocala(text, cl);
    } catch (e) {
      inchideStrat();
      if (e instanceof EroareAuth) return ecranNeautorizat();
      toast(e.message, true);
    }
  };
  Mic.laOprireAuto = opreste;
  strat('<h2>Te ascult…</h2><p class="text-2">' + (cl ? 'Comandă despre <b>' + esc(cl.nume) + '</b>. ' : '') + 'Spune ce vrei, apoi apasă Gata. Poți spune și „deschide NAESIA”.</p>' +
    '<div class="voce-unda"><span></span><span></span><span></span><span></span><span></span></div><p class="mic" id="voce-stare">0:00</p>' +
    '<div class="butoane"><button class="buton" id="voce-renunt">Renunț</button><button class="buton principal" id="voce-stop">Gata</button></div>',
  () => {
    $('#voce-stop').onclick = opreste;
    $('#voce-renunt').onclick = async () => { clearInterval(ceas); await Mic.opreste(); inchideStrat(); };
    ceas = setInterval(() => { const el = $('#voce-stare'); if (el) el.textContent = durataText(Mic.secunde()); }, 500);
  });
}
function arataComandaVocala(text, clientPagina) {
  const nav = text.match(/^\s*(deschide|arat[aă](-mi)?|du-m[aă] la|mergi la|intr[aă] (pe|la))\s+(.+)$/i);
  if (nav) {
    const c = gasesteClient(nav[5] || nav[4] || text);
    const sub = /urgen/i.test(text) ? 'urgent' : /de f[aă]cut/i.test(text) ? 'facut' : /[iî]mbun[aă]t[aă][tț]/i.test(text) ? 'imbunatatit' : /claude|conversa/i.test(text) ? 'claude' : 'status';
    if (c) { inchideStrat(); location.hash = '#/client/' + encodeURIComponent(c.slug) + '/' + sub; toast('Deschid ' + c.nume + '.'); return; }
    if (/urgen/i.test(text)) { inchideStrat(); S.filtruClienti = 'urgent'; location.hash = '#/clienti'; return; }
    if (/aprob|azi/i.test(text)) { inchideStrat(); location.hash = '#/azi'; return; }
  }
  const mentionat = gasesteClient(text);
  const tinta = clientPagina || mentionat;
  strat('<h2>Am înțeles</h2><textarea id="voce-text" class="voce-text">' + esc(text) + '</textarea>' +
    '<p class="mic">' + (tinta ? 'Pleacă la Claude ca mesaj despre <b>' + esc(tinta.nume) + '</b>.' : 'Pleacă la Claude ca mesaj nou.') + ' Poți corecta textul înainte.</p>' +
    '<div class="butoane"><button class="buton" id="voce-renunt">Renunț</button><button class="buton principal" id="voce-trimite">Trimite lui Claude</button></div>',
  () => {
    $('#voce-renunt').onclick = inchideStrat;
    $('#voce-trimite').onclick = async () => {
      const t = $('#voce-text').value.trim();
      if (!t) return;
      $('#voce-trimite').disabled = true;
      try {
        const r = await api('/api/comanda', { method: 'POST', body: tinta ? { text: t, client: tinta.slug } : { text: t } });
        if (r.ok === false) throw new Error(r.eroare || 'nu s-a trimis');
        inchideStrat();
        S.fireLa = 0;
        if (tinta) delete S.clienti[tinta.slug];
        location.hash = '#/fir/' + r.fir;
      } catch (e) {
        inchideStrat();
        if (e instanceof EroareAuth) return ecranNeautorizat();
        toast(e.message, true);
      }
    };
  });
}

/* „Asculta” la raspunsurile lui Claude: pornesti tu, nimic nu se citeste singur */
const Redare = { audio: null, buton: null };
function opresteRedarea() {
  if (Redare.audio) { Redare.audio.pause(); URL.revokeObjectURL(Redare.audio.src); }
  if (Redare.buton) Redare.buton.textContent = '▶ Ascultă';
  Redare.audio = null; Redare.buton = null;
}
async function asculta(buton, text) {
  if (Redare.buton === buton) { opresteRedarea(); return; }
  opresteRedarea();
  Redare.buton = buton;
  buton.textContent = 'Se pregătește…';
  try {
    const blob = await apiCiteste(text);
    if (Redare.buton !== buton) return;
    const a = new Audio(URL.createObjectURL(blob));
    Redare.audio = a;
    a.onended = opresteRedarea;
    buton.textContent = '■ Oprește';
    await a.play();
  } catch (e) {
    opresteRedarea();
    if (e instanceof EroareAuth) return ecranNeautorizat();
    toast(e.message || 'Nu pot reda.', true);
  }
}

/* ------------------------------------------------------------ pornire */
function legaturaPentruAplicatie() {
  try { if (cfg && window.Aplicatie && window.Aplicatie.legatura) window.Aplicatie.legatura(cfg.api, cfg.cheie); } catch (e) { /* nu e APK */ }
}
async function porneste() {
  const fab = $('#voce-fab');
  if (fab) { if (window.MediaRecorder) fab.onclick = comandaVocala; else fab.hidden = true; }
  $('#reimprospateaza').onclick = () => { S.stareLa = 0; S.fireLa = 0; S.clienti = {}; randeaza(true); };
  window.addEventListener('hashchange', () => { opresteRedarea(); randeaza(false); });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') { trimiteToateAcum(true); return; }   // deciziile din cele 5 secunde pleacă acum
    if (document.visibilityState === 'visible' && cfg) randeaza(true);
  });
  window.addEventListener('pagehide', () => trimiteToateAcum(true));
  const p = citestePerechea();
  if (p) {
    const ok = await imperecheaza(p);
    if (!ok) return;
  }
  if (cfg && !location.hash) location.hash = '#/azi';
  legaturaPentruAplicatie();
  if (cfg) reiaActiunileSalvate();   // decizii rămase din cele 5 secunde, când aplicația s-a închis
  if (cfg) api('/api/mesaje').then((r) => { S.mesaje = r.mesaje || []; S.mesajeLa = Date.now(); actualizeazaInsigne(); }).catch(() => {});
  randeaza(false);
  if (cfg) incarcaFire(false).catch(() => {});
  if ('serviceWorker' in navigator && location.protocol === 'https:' && !window.Aplicatie) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}

porneste();
