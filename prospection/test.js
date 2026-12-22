// Simule Google (Sheets, Gmail, web) : aucun envoi réel. Lancer : node prospection/test.js
const fs = require('fs'), vm = require('vm'), path = require('path'), assert = require('assert');

function monde() {
  const w = { envoyes: [], fils: {}, web: {}, props: {}, onglets: {}, maintenant: new Date('2027-01-05T09:00:00Z'), plante: false };
  class D extends Date { constructor(...a) { a.length ? super(...a) : super(w.maintenant); } }
  const onglet = () => { const v = []; return {
    v, getLastRow: () => v.length, getMaxRows: () => 1000, setFrozenRows() {}, appendRow: r => v.push([...r]),
    getDataRange: () => ({ getValues: () => v.map(r => [...r]) }), getActiveCell: () => ({ getRow: () => 2 }),
    getRange: (l, c) => ({ setValue: x => { v[l - 1][c - 1] = x; }, setNumberFormat() {}, setDataValidation() {},
      setValues: m => m.forEach((r, i) => { v[l - 1 + i] = [...r]; }) }) }; };
  const valid = { requireValueInList: () => valid, build() {} };
  const decl = { timeBased: () => decl, everyDays: () => decl, atHour: () => decl, inTimezone: () => decl, create() {} };
  const classeur = { getSheetByName: n => w.onglets[n], insertSheet: n => (w.onglets[n] = onglet()), toast() {} };
  const ctx = { console: { log() {} }, Date: D,
    SpreadsheetApp: { getActive: () => classeur, flush() {}, newDataValidation: () => valid },
    ScriptApp: { getProjectTriggers: () => [], newTrigger: () => decl },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => w.props[k], setProperty: (k, x) => { w.props[k] = x; } }) },
    Session: { getEffectiveUser: () => ({ getEmail: () => 'moi@gmail.com' }) },
    Utilities: { formatDate: (d, z, f) => f === 'u' ? String(d.getUTCDay() || 7) : d.toISOString().slice(0, 10) },
    UrlFetchApp: { fetch: (u, o) => { if (o && o.payload && o.payload.data) (w.requetes = w.requetes || []).push(o.payload.data); const r = w.web[u]; return { getResponseCode: () => r === undefined ? 404 : 200, getContentText: () => r }; } },
    GmailApp: { getThreadById: id => w.fils[id], search: () => [], sendEmail: (a, o, t) => w.envoyes.push({ a, o, t }),
      createDraft: (a, o, t) => ({ send() {
        if (w.plante) throw new Error('panne');
        w.envoyes.push({ a, o, t }); const id = 'f' + w.envoyes.length, m = [{ getFrom: () => 'moi@gmail.com' }];
        w.fils[id] = { m, getMessages: () => m }; return { getThread: () => ({ getId: () => id }) };
      } }) } };
  vm.createContext(ctx); vm.runInContext(fs.readFileSync(path.join(__dirname, 'Code.gs'), 'utf8'), ctx);
  w.ctx = ctx; w.p = () => w.onglets.Prospects.v.slice(1);
  w.regle = (k, x) => { w.onglets['Réglages'].v.find(r => r[0] === k)[1] = x; };
  w.jours = n => { w.maintenant = new Date(+w.maintenant + n * 864e5); };
  w.repond = (id, de, t) => w.fils[id].m.push({ getFrom: () => de, getPlainBody: () => t });
  w.web['https://overpass-api.de/api/interpreter'] = JSON.stringify({ elements: [
    { type: 'node', id: 1, tags: { name: '=Educ Canin', amenity: 'animal_training', website: 'educ.fr', 'addr:city': 'Melun' } },
    { type: 'node', id: 2, tags: { name: 'Véto', amenity: 'veterinary', email: 'contact@veto.fr' } },
    { type: 'node', id: 3, tags: { name: 'Pension', amenity: 'animal_boarding', 'contact:instagram': '@pension' } },
    { type: 'node', id: 4, tags: { name: 'Véto bis', amenity: 'veterinary', email: 'contact@veto.fr' } }] });
  w.web['https://educ.fr'] = '<a href="/contact">Contact</a><img src="logo@2x.png"> <a href="https://www.instagram.com/educ">i</a>';
  w.web['https://educ.fr/contact'] = 'perso@gmail.com contact@educ.fr';
  ctx.installer(); return w;
}
const pret = () => { const w = monde(); w.ctx.chercherProspects(); w.regle('MODE', 'REEL'); w.regle('NOUVEAUX_PAR_JOUR', '0'); return w; };
const zones = q => [...q.matchAll(/ref:INSEE"="(\w+)"/g)].map(m => m[1]);
const cas = {
  'toute la France : 96 départements parcourus, puis on recommence': () => {
    const w = monde(); for (let i = 0; i < 21; i++) w.ctx.chercherProspects();
    const vus = w.requetes.map(zones); assert.strictEqual(new Set(vus.slice(0, 20).flat()).size, 96);
    assert.ok(vus.flat().includes('2A') && !vus.flat().includes('20')); assert.deepStrictEqual(vus[20], vus[0]);
  },
  'panne : les départements ne sont pas sautés': () => {
    const w = monde(), sauve = w.web; w.web = {}; w.ctx.chercherProspects(); w.web = sauve; w.ctx.chercherProspects();
    assert.deepStrictEqual(zones(w.requetes[2]), zones(w.requetes[0]));
  },
  'ligne ajoutée à la main : jamais vide, message préparé, à valider': () => {
    const w = pret(), l = Array(15).fill(''); l[0] = 'OK'; l[1] = 'Club'; l[4] = 'info@club.fr'; w.onglets.Prospects.v.push(l);
    w.ctx.passageDuJour(); assert.strictEqual(w.envoyes.length, 0);
    assert.strictEqual(l[0], 'À valider'); assert.match(l[9], /X-Back/);
  },
  'annuaire en panne : serveur de secours, puis arrêt propre': () => {
    const w = monde(), a = 'https://overpass-api.de/api/interpreter';
    w.web['https://overpass.private.coffee/api/interpreter'] = w.web[a]; delete w.web[a];
    w.ctx.chercherProspects(); assert.strictEqual(w.p().length, 3);
    const v = monde(); v.web = {}; v.ctx.chercherProspects(); assert.strictEqual(v.p().length, 0);
  },
  'recherche : e-mail du site, dédoublonnage, formule neutralisée': () => {
    const w = monde(); w.ctx.chercherProspects(); w.ctx.chercherProspects();
    assert.strictEqual(w.p().length, 3);
    const e = w.p().find(l => l[1] === 'educateur');
    assert.strictEqual(e[4], 'contact@educ.fr'); assert.strictEqual(e[2], 'Educ Canin'); assert.match(e[7], /educ\.fr/);
    assert.strictEqual(w.p().find(l => l[1] === 'pension')[0], 'Sans e-mail');
  },
  'TEST : rien ne part, même avec OK': () => {
    const w = monde(); w.ctx.chercherProspects(); w.p()[0][0] = 'OK'; w.ctx.passageDuJour(); assert.strictEqual(w.envoyes.length, 0);
  },
  'REEL : seules les lignes OK partent, avec source et STOP': () => {
    const w = pret(); w.p()[0][0] = 'OK'; w.ctx.passageDuJour(); w.ctx.passageDuJour();
    assert.strictEqual(w.envoyes.length, 1); assert.match(w.envoyes[0].t, /Répondez STOP/); assert.match(w.envoyes[0].t, /vient de : votre site/);
  },
  '2 relances puis arrêt': () => {
    const w = pret(); w.p()[0][0] = 'OK'; w.ctx.passageDuJour();
    for (let i = 0; i < 40; i++) { w.jours(1); w.ctx.passageDuJour(); }
    assert.strictEqual(w.envoyes.length, 3); assert.strictEqual(w.p()[0][0], 'Terminé');
  },
  'réponse : plus de relance, notre STOP cité ne compte pas': () => {
    const w = pret(); w.p()[0][0] = 'OK'; w.ctx.passageDuJour();
    w.repond('f1', 'contact@educ.fr', 'Oui, dites-moi !\nLe 5 janv. 2027, Adil a écrit :\n> Répondez STOP');
    w.jours(7); w.ctx.passageDuJour(); assert.strictEqual(w.p()[0][0], 'A répondu'); assert.strictEqual(w.envoyes.length, 1);
  },
  'STOP : définitif, même si la ligne repasse à OK': () => {
    const w = pret(); w.p()[0][0] = 'OK'; w.ctx.passageDuJour(); w.repond('f1', 'contact@educ.fr', 'STOP merci');
    w.jours(1); w.ctx.passageDuJour(); assert.strictEqual(w.p()[0][0], 'Stop');
    w.p()[0][0] = 'OK'; w.ctx.passageDuJour(); assert.strictEqual(w.envoyes.length, 1);
  },
  'adresse invalide': () => {
    const w = pret(); w.p()[0][0] = 'OK'; w.ctx.passageDuJour(); w.repond('f1', 'mailer-daemon@googlemail.com', 'échec');
    w.jours(1); w.ctx.passageDuJour(); assert.strictEqual(w.p()[0][0], 'Invalide');
  },
  'panne pendant l\'envoi : jamais de doublon': () => {
    const w = pret(); w.p()[0][0] = 'OK'; w.plante = true; assert.throws(() => w.ctx.passageDuJour());
    w.plante = false; w.jours(10); w.ctx.passageDuJour(); assert.strictEqual(w.envoyes.length, 0);
  },
  'plafond par jour et week-end': () => {
    const w = pret(); w.regle('ENVOIS_PAR_JOUR', '1'); w.p().slice(0, 2).forEach(l => { l[0] = 'OK'; l[4] = 'contact@educ.fr'; });
    w.maintenant = new Date('2027-01-09T09:00:00Z'); w.ctx.passageDuJour(); assert.strictEqual(w.envoyes.length, 0);
    w.jours(2); w.ctx.passageDuJour(); w.ctx.passageDuJour(); assert.strictEqual(w.envoyes.length, 1);
  },
  'accroche IA douteuse refusée': () => {
    const { ctx } = monde(); assert.strictEqual(ctx.accrocheValide_('Profitez de 50 % sur toute la boutique FURRLY'), '');
    assert.ok(ctx.accrocheValide_('Vous proposez des cours collectifs en forêt à Melun.'));
  }
};
let ko = 0;
for (const [n, f] of Object.entries(cas)) { try { f(); console.log('OK  ', n); } catch (e) { ko++; console.log('KO  ', n, '\n', e.stack.split('\n').slice(0, 6).join('\n')); } }
process.exit(ko ? 1 : 0);
